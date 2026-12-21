import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
	Camera,
	ChevronLeft,
	Square,
	Gauge,
	Link2,
	PictureInPicture2,
	Settings2,
	MessageSquareOff,
	MessageSquareText,
	AudioLines,
	CalendarDays,
	Download,
	FileJson,
	FileText,
	FileVideo,
	Gamepad2,
	ListVideo,
	Maximize,
	Minimize,
	MonitorPlay,
	Pause,
	Play,
	RefreshCw,
	RotateCcw,
	RotateCw,
	Volume1,
	Volume2,
	VolumeX,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import {
	Button,
	Menu,
	MenuItem,
	MenuSeparator,
	type MenuTriggerProps,
	Popover,
	buttonProps,
	useClose,
} from 'xantoom-design/react';
import { useT } from '@/i18n';
import type { StreamDetail } from '@/lib/api';
import { formatClock, formatPercent, formatNumber, formatDate, formatDuration, formatQuality } from '@/lib/format';
import { resumeAt } from '@/lib/progress';
import { streamQuery } from '@/lib/queries';
import { useCan, useRouteParams } from '@/lib/session';
import { boxArt } from '@/lib/twitch';
import { ChatPanel } from '@/player/ChatPanel';
import { type Clock, createClock, useClock } from '@/player/clock';
import { type Engine, type EngineError, type PlaybackState, createEngine } from '@/player/engine';
import type { Moment } from '@/player/moments';
import { NextStream } from '@/player/NextStream';
import { type Preview, createPreview } from '@/player/preview';
import { ReplayPanel, useMoments } from '@/player/ReplayPanel';
import { createVideoTaps } from '@/player/taps';
import { Timeline } from '@/player/Timeline';
import { usePlaybackProgress } from '@/player/usePlaybackProgress';
import { usePrefs } from '@/stores/prefs';
import { Avatar } from '@/ui/Avatar';
import { expiresSoon, RecordingBadge } from '@/ui/MediaStatus';
import { usePageTitle } from '@/ui/pageNavigation';
import { PageLoading, Spinner } from '@/ui/Spinner';
import { toast } from '@/ui/Toasts';
import { NotFound, ResourceError } from './NotFound';

/** Starts a download of each link, one after the other (browsers allow a few in a row from a click). */
function downloadAll(urls: string[]) {
	urls.forEach((url, index) => {
		setTimeout(() => {
			const link = document.createElement('a');
			link.href = url;
			link.rel = 'noopener';
			link.download = '';
			document.body.append(link);
			link.click();
			link.remove();
		}, index * 600);
	});
}

/** Fingers rather than a mouse: phones and tablets. */
function touch() {
	return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
}

/** `screen.orientation` with `lock`, which TypeScript's DOM types leave out. */
function screenOrientation() {
	return (typeof screen === 'undefined' ? undefined : screen.orientation) as
		| (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
		| undefined;
}

function useFullscreen(target: React.RefObject<HTMLElement | null>) {
	const [active, setActive] = useState(false);
	const native = typeof document !== 'undefined' && document.fullscreenEnabled;
	useEffect(() => {
		const onChange = () => {
			setActive(document.fullscreenElement === target.current && target.current !== null);
		};
		document.addEventListener('fullscreenchange', onChange);
		return () => {
			document.removeEventListener('fullscreenchange', onChange);
		};
	}, [target]);
	const toggle = useCallback(() => {
		if (!native) {
			// Phones without element fullscreen: the studio covers the page instead.
			setActive((value) => !value);
			return;
		}
		if (document.fullscreenElement) {
			screenOrientation()?.unlock?.();
			void document.exitFullscreen();
			return;
		}
		void target.current
			?.requestFullscreen({ navigationUI: 'hide' })
			// A phone or tablet turns to landscape, where the browser allows it (Android does).
			.then(async () => {
				if (touch()) await screenOrientation()?.lock?.('landscape');
			})
			.catch(() => undefined);
	}, [native, target]);
	return { active, toggle, native };
}

/**
 * The system's media controls (lock screen, notification, keyboard media keys, headset): what is
 * playing, its position, and play, pause and seeking from there.
 */
function useMediaSession({
	stream,
	playing,
	speed,
	clock,
	duration,
	togglePlay,
	seekBy,
	seekTo,
}: {
	stream: StreamDetail;
	playing: boolean;
	speed: number;
	clock: Clock;
	duration: number;
	togglePlay: () => void;
	seekBy: (delta: number) => void;
	seekTo: (seconds: number) => void;
}) {
	const t = useT();
	const title = stream.title || t.stream.untitled;
	useEffect(() => {
		if (!('mediaSession' in navigator)) return;
		const artwork = stream.has_thumbnail
			? [{ src: `/api/streams/${stream.id}/thumbnail`, type: 'image/jpeg' }]
			: stream.streamer_avatar
				? [{ src: stream.streamer_avatar }]
				: [];
		navigator.mediaSession.metadata = new MediaMetadata({
			title,
			artist: stream.streamer_name,
			album: stream.game ?? undefined,
			artwork,
		});
		return () => {
			navigator.mediaSession.metadata = null;
		};
	}, [stream.id, stream.has_thumbnail, stream.streamer_avatar, stream.streamer_name, stream.game, title]);

	// Set once: each action reads the player as it is when it comes.
	const onAction = useEffectEvent((action: MediaSessionAction, details: MediaSessionActionDetails) => {
		if (action === 'play' && !playing) togglePlay();
		else if (action === 'pause' && playing) togglePlay();
		else if (action === 'seekbackward') seekBy(-(details.seekOffset ?? 10));
		else if (action === 'seekforward') seekBy(details.seekOffset ?? 10);
		else if (action === 'seekto' && details.seekTime !== undefined) seekTo(details.seekTime);
	});
	useEffect(() => {
		if (!('mediaSession' in navigator)) return;
		const session = navigator.mediaSession;
		const actions: MediaSessionAction[] = ['play', 'pause', 'seekbackward', 'seekforward', 'seekto'];
		for (const action of actions) {
			try {
				session.setActionHandler(action, (details) => {
					onAction(action, details);
				});
			} catch {
				// An action this browser doesn't know.
			}
		}
		return () => {
			for (const action of actions) {
				try {
					session.setActionHandler(action, null);
				} catch {
					// Same as above.
				}
			}
		};
	}, []);

	useEffect(() => {
		if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
	}, [playing]);

	// The position, for the system's own bar: once a second is plenty, read from the clock without
	// drawing anything again.
	useEffect(() => {
		if (!('mediaSession' in navigator) || !(duration > 0)) return;
		let last = -1;
		const update = () => {
			const second = Math.floor(clock.get());
			if (second === last) return;
			last = second;
			try {
				navigator.mediaSession.setPositionState({
					duration,
					position: Math.min(second, duration),
					playbackRate: speed,
				});
			} catch {
				// A position past the end, while the duration settles.
			}
		};
		update();
		return clock.subscribe(update);
	}, [clock, duration, speed]);
}

export function StudioPage() {
	const { login, id } = useRouteParams();
	const navigate = useNavigate();
	const t = useT();
	const valid = /^\d+$/.test(id);
	const detail = useQuery({
		enabled: valid,
		...streamQuery(id),
		refetchOnWindowFocus: false,
		// A broadcast still being recorded opens once it ends.
		refetchInterval: (query) => (query.state.data?.status === 'recording' ? 15_000 : false),
	});
	// An old link with the channel's former name lands on the current one.
	const actual = detail.data?.streamer_login;
	const opening = detail.isPending || (!detail.isFetchedAfterMount && detail.isStale && detail.isFetching);
	usePageTitle(
		detail.data ? [detail.data.title || t.stream.untitled, detail.data.streamer_name].join(' · ') : login,
		!opening,
	);
	useEffect(() => {
		if (actual && actual !== login)
			void navigate({ to: '/$login/$id', params: { login: actual, id }, hash: true, replace: true });
	}, [actual, login, id, navigate]);
	if (!valid) return <NotFound />;
	// A link kept too long may have expired: the page opens with a fresh one.
	if (opening) return <PageLoading layout="screen" label={t.states.recording} />;
	if (detail.error)
		return (
			<ResourceError
				resource="recording"
				error={detail.error}
				retry={() => void detail.refetch()}
				busy={detail.isFetching}
			/>
		);
	if (detail.data.status === 'recording') return <StillRecording stream={detail.data} />;
	return (
		<Studio
			key={id}
			stream={detail.data}
			seen={detail.dataUpdatedAt}
			reload={async () => {
				const fresh = await detail.refetch();
				return fresh.data ?? null;
			}}
		/>
	);
}

/** The part that should start playing on its own: the next one, once the previous ended. */
let playNext: number | null = null;

/** The rest of the same broadcast, when it was cut in parts. */
function nextPart(stream: StreamDetail): number | undefined {
	const index = stream.parts.findIndex(([id]) => id === stream.id);
	return index >= 0 ? stream.parts[index + 1]?.[0] : undefined;
}

function Studio({
	stream: initial,
	seen,
	reload,
}: {
	stream: StreamDetail;
	/** When the recording was read: what is soon is counted from there. */
	seen: number;
	reload: () => Promise<StreamDetail | null>;
}) {
	const t = useT();
	const canDownload = useCan('streams.download');
	// Only what the player uses: the theme or the language changing don't draw it again.
	const volume = usePrefs((state) => state.volume);
	const muted = usePrefs((state) => state.muted);
	const chatWidth = usePrefs((state) => state.chatWidth);
	const compressor = usePrefs((state) => state.compressor);
	const setPrefs = usePrefs((state) => state.set);
	const [stream, setStream] = useState(initial);
	const moments = useMoments(initial.id, initial.chat_messages > 0);
	const activeClip = useRef<Moment | null>(null);
	// Keep the full recording's position until the viewer returns to normal playback.
	const clipOrigin = useRef<number | null>(null);
	const [clip, setClip] = useState<Moment | null>(null);
	const leaveClip = useCallback(() => {
		activeClip.current = null;
		setClip(null);
	}, []);
	const root = useRef<HTMLDivElement>(null);
	const stage = useRef<HTMLDivElement>(null);
	const surface = useRef<HTMLDivElement>(null);
	const engine = useRef<Engine | null>(null);
	const [initialLaunch] = useState(() => {
		const carryOn = playNext === initial.id;
		playNext = null;
		const timestamp = /^#t=(\d+)$/.exec(window.location.hash);
		const seconds = Number(timestamp?.[1]);
		const at = seconds >= 0 && seconds * 1000 < initial.duration_ms ? seconds : resumeAt(initial);
		return { at: carryOn ? 0 : at, autoplay: carryOn };
	});
	const [duration, setDuration] = useState(initial.duration_ms / 1000);
	const [speed, setSpeed] = useState(1);
	const [buffered, setBuffered] = useState(0);
	const [clock] = useState(() => createClock(initialLaunch.at));
	const [state, setState] = useState<PlaybackState>({ playing: false, waiting: false, ended: false });
	const [opening, setOpening] = useState(true);
	const [error, setError] = useState<EngineError | null>(null);
	const [cue, setCue] = useState<PlaybackCue | null>(null);
	const adjustVolume = (level: number, silent: boolean) => {
		setPrefs({ volume: level, muted: silent });
		setCue({ kind: 'volume', value: silent ? 0 : level });
	};
	const [controls, setControls] = useState(true);
	const [scrub, setScrub] = useState<number | null>(null);
	const [hovering, setHovering] = useState(false);
	const hideTimer = useRef(0);
	const [taps] = useState(createVideoTaps);
	// Touch can synthesize a plain MouseEvent for dblclick after the pointer gesture.
	const mouseGesture = useRef(false);
	const fullscreen = useFullscreen(root);
	const [chaptersOpen, setChaptersOpen] = useState(false);
	const [preview, setPreview] = useState<Preview | null>(null);
	// The chat shows beside or under the video, except in full screen on a phone or tablet, where
	// the video takes it all. A choice made with the chat button holds until full screen changes.
	const [chatChoice, setChatChoice] = useState<{ fullscreen: boolean; hidden: boolean } | null>(null);
	const chatHidden = chatChoice?.fullscreen === fullscreen.active ? chatChoice.hidden : fullscreen.active && touch();
	const toggleChat = useCallback(() => {
		setChatChoice({ fullscreen: fullscreen.active, hidden: !chatHidden });
	}, [fullscreen.active, chatHidden]);

	// Controls fade out while playing and the pointer rests.
	const poke = useCallback(() => {
		setControls(true);
		window.clearTimeout(hideTimer.current);
		hideTimer.current = window.setTimeout(() => {
			setControls(false);
		}, 2600);
	}, []);

	useEffect(() => {
		return () => {
			window.clearTimeout(hideTimer.current);
		};
	}, []);

	const open = useCallback(
		(url: string, durationMs: number, at: number, autoplay: boolean) => {
			engine.current?.dispose();
			const next = createEngine(url, durationMs / 1000, { startAt: at, autoplay });
			engine.current = next;
			setPreview((previous) => {
				previous?.close();
				return createPreview(async () => next.previewContext());
			});
			setOpening(true);
			setBuffered(0);
			setError(null);
			let last = 0;
			next.onTime = (value) => {
				if (engine.current !== next) return;
				const end = activeClip.current?.end_ms;
				if (end != null && value * 1000 >= end) {
					leaveClip();
					next.pause();
					if (value > end / 1000) next.seek(end / 1000);
					clock.set(end / 1000);
					return;
				}
				// The clock reads ten times a second: enough for the bar, cheap for React.
				const now = performance.now();
				if (now - last > 100) {
					last = now;
					clock.set(value);
				}
			};
			next.onBuffered = (end) => {
				setBuffered(end);
			};
			let wasPlaying = false;
			next.onState = (value) => {
				if (engine.current !== next) return;
				if (value.ended && clipOrigin.current !== null) {
					wasPlaying = false;
					leaveClip();
					setState({ ...value, ended: false });
					return;
				}
				if (value.playing && !activeClip.current && !wasPlaying) clipOrigin.current = null;
				if (value.playing && !wasPlaying) poke();
				wasPlaying = value.playing;
				setState(value);
			};
			next.onError = (kind) => {
				if (engine.current !== next) return;
				setError(kind);
				setOpening(false);
			};
			if (surface.current) next.attach(surface.current);
			const { volume, muted, compressor } = usePrefs.getState();
			next.setVolume(volume, muted);
			next.setCompressor(compressor);
			next.ready
				.then((length) => {
					if (engine.current !== next) return;
					setDuration(length);
					setOpening(false);
					if (autoplay) void next.play();
				})
				.catch(() => undefined);
		},
		[clock, poke, leaveClip],
	);

	// Opened once per recording (the page is keyed by it): a fresher answer for the same one, such
	// as the refresh button's, must not open the player again over the one playing.
	const first = useRef(initial);
	useEffect(() => {
		const start = first.current;
		open(start.video_url, start.duration_ms, initialLaunch.at, initialLaunch.autoplay);
		return () => {
			engine.current?.dispose();
			engine.current = null;
		};
	}, [open, initialLaunch]);

	useEffect(() => {
		engine.current?.setVolume(volume, muted);
	}, [volume, muted]);

	useEffect(() => {
		engine.current?.setCompressor(compressor);
	}, [compressor]);

	useEffect(() => {
		if (!opening) engine.current?.setSpeed(speed);
	}, [speed, opening]);

	useEffect(
		() => () => {
			preview?.close();
		},
		[preview],
	);

	// A broadcast cut in parts (the picture changed) plays on into the next one.
	const navigate = useNavigate();
	useEffect(() => {
		if (!state.ended) return;
		const next = nextPart(stream);
		if (!next) return;
		playNext = next;
		void navigate({ to: '/$login/$id', params: { login: stream.streamer_login, id: String(next) } });
	}, [state.ended, stream, navigate]);

	const togglePlay = useCallback(() => {
		const current = engine.current;
		if (!current) return;
		if (state.playing) current.pause();
		else void current.play();
	}, [state.playing]);

	const seekTo = useCallback(
		(seconds: number) => {
			const at = Math.max(0, Math.min(duration, seconds));
			const current = activeClip.current;
			if (current && (at * 1000 < current.start_ms || at * 1000 >= (current.end_ms ?? 0))) leaveClip();
			if (!activeClip.current) clipOrigin.current = null;
			engine.current?.seek(at);
			clock.set(at);
		},
		[clock, duration, leaveClip],
	);

	const seekBy = useCallback(
		(delta: number) => {
			if (!engine.current) return;
			const target = Math.max(0, Math.min(duration, engine.current.time() + delta));
			seekTo(target);
			setCue({ kind: delta < 0 ? 'back' : 'forward', value: target });
		},
		[seekTo, duration],
	);

	/** One picture back or forward, aiming at its middle so that rounding never repeats or skips one. */
	const stepFrame = (delta: 1 | -1) => {
		if (!engine.current || state.playing || opening) return;
		const fps = stream.fps || 30;
		const frame = Math.floor(engine.current.time() * fps + 0.001);
		seekTo((frame + delta + 0.5) / fps);
	};

	const playClip = (item: Moment) => {
		const current = engine.current;
		if (!current) return;
		clipOrigin.current ??= clock.get();
		activeClip.current = item;
		setClip(item);
		current.seek(item.start_ms / 1000);
		clock.set(item.start_ms / 1000);
		void current.play();
	};

	usePlaybackProgress(
		initial,
		clock,
		duration,
		initialLaunch.at,
		state.playing && !state.waiting && !opening && !error,
		clipOrigin,
	);
	// For the chat's time stamps: the same function on every draw, so its lines don't draw again.
	const seekToMs = useCallback(
		(ms: number) => {
			seekTo(ms / 1000);
		},
		[seekTo],
	);

	// The frame on screen, saved as a PNG at the video's own size, named after the channel and the time.
	const snapshot = async () => {
		const current = engine.current;
		const blob = current ? await current.snapshot() : null;
		if (!current || !blob) {
			toast.error(t.player.snapshotFailed);
			return;
		}
		const at = formatClock(current.time()).replaceAll(':', '-');
		const link = document.createElement('a');
		link.href = URL.createObjectURL(blob);
		link.download = `${stream.streamer_login}-${stream.id}-${at}.png`;
		document.body.append(link);
		link.click();
		link.remove();
		setTimeout(() => {
			URL.revokeObjectURL(link.href);
		}, 10_000);
	};

	const copyTime = async () => {
		const url = new URL(window.location.pathname, window.location.origin);
		url.hash = `t=${Math.floor(clock.get())}`;
		try {
			await navigator.clipboard.writeText(url.href);
			toast.ok(t.player.copied);
		} catch {
			toast.error(t.player.copyFailed);
		}
	};

	const refresh = async () => {
		const fresh = await reload();
		if (!fresh) return;
		const at = engine.current?.time() ?? 0;
		setStream(fresh);
		open(fresh.video_url, fresh.duration_ms, at, state.playing);
	};

	// Keyboard: the shortcuts of most players. Listened to once; each key reads the player as it is.
	const onKey = useEffectEvent((event: KeyboardEvent) => {
		const target = event.target as HTMLElement | null;
		if (
			event.defaultPrevented ||
			event.isComposing ||
			(target && target !== document.body && target.id !== 'main' && !stage.current?.contains(target)) ||
			target?.closest(
				'input, textarea, select, [contenteditable], [role=menu], [role=dialog], dialog, .x-toaster',
			)
		)
			return;
		if (event.ctrlKey || event.metaKey || event.altKey) return;

		const { volume, muted } = usePrefs.getState();
		let handled = true;
		switch (event.key) {
			case ' ':
			case 'k':
				if (target?.tagName === 'BUTTON' && event.key === ' ') return;
				togglePlay();
				break;
			case 'ArrowLeft':
			case 'j':
				seekBy(event.key === 'j' ? -10 : -5);
				break;
			case 'ArrowRight':
			case 'l':
				seekBy(event.key === 'l' ? 10 : 5);
				break;
			case 'ArrowUp':
				adjustVolume(Math.min(1, volume + 0.05), false);
				break;
			case 'ArrowDown':
				adjustVolume(Math.max(0, volume - 0.05), muted);
				break;
			case 'm':
				adjustVolume(volume, !muted);
				break;
			case 'f':
				fullscreen.toggle();
				break;
			case 'c':
				toggleChat();
				break;
			case ',':
				stepFrame(-1);
				break;
			// Without Shift on a French keyboard, as on other players.
			case '.':
			case ';':
				stepFrame(1);
				break;
			case 'Home':
				seekTo(0);
				break;
			case 'End':
				seekTo(Math.max(0, duration - 1));
				break;
			default:
				handled = false;
		}
		if (handled) {
			event.preventDefault();
			poke();
		}
	});
	useEffect(() => {
		const listener = (event: KeyboardEvent) => {
			onKey(event);
		};
		window.addEventListener('keydown', listener);
		return () => {
			window.removeEventListener('keydown', listener);
		};
	}, []);

	useMediaSession({ stream, playing: state.playing, speed, clock, duration, togglePlay, seekBy, seekTo });

	const downloads = {
		video: stream.download_url,
		json: `/api/streams/${stream.id}/chat.json`,
		ass: `/api/streams/${stream.id}/chat.ass`,
	};
	const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
	const pseudoFullscreen = fullscreen.active && !fullscreen.native;
	// What lies on the picture shows while the pointer is over it, and while paused.
	const overlay = (hovering && controls) || !state.playing || chaptersOpen || scrub !== null;

	return (
		<div
			ref={root}
			// The stage and chat share a row only when both sets of controls fit.
			data-chat-width={chatWidth}
			style={
				{
					'--chat-track': chatHidden ? '0px' : 'var(--chat-width)',
					'--picture-ratio': stream.width && stream.height ? stream.width / stream.height : 16 / 9,
				} as React.CSSProperties
			}
			className={`studio bg-bg h-dvh ${pseudoFullscreen ? 'fixed inset-0 z-[60]' : ''}`}
		>
			<section
				ref={stage}
				tabIndex={-1}
				aria-label={stream.title || t.stream.untitled}
				className={`@container relative min-h-0 bg-black focus-visible:-outline-offset-4 focus-visible:outline-white select-none ${overlay ? '' : 'cursor-none'}`}
				onPointerMove={() => {
					setHovering(true);
					poke();
				}}
				onPointerDown={(event) => {
					if (!surface.current?.contains(event.target as Node)) taps.cancel();
					poke();
				}}
				onPointerLeave={(event) => {
					if (event.pointerType === 'mouse') setHovering(false);
				}}
			>
				<div
					ref={surface}
					className="absolute inset-0 touch-manipulation"
					onPointerDown={(event) => {
						mouseGesture.current = event.pointerType === 'mouse';
						if (mouseGesture.current || !event.isPrimary) taps.cancel();
						else taps.down(event.clientX, event.clientY, event.timeStamp);
					}}
					onPointerMove={(event) => {
						taps.move(event.clientX, event.clientY);
					}}
					onPointerCancel={taps.cancel}
					onPointerUp={(event) => {
						if (event.pointerType === 'mouse' || !event.isPrimary) return;
						const box = event.currentTarget.getBoundingClientRect();
						const gesture = taps.up(
							event.clientX,
							event.clientY,
							event.timeStamp,
							(event.clientX - box.left) / box.width,
						);
						if (!gesture) return;
						setHovering(true);
						if (gesture === 'back') seekBy(-5);
						if (gesture === 'forward') seekBy(5);
						if (gesture === 'fullscreen') fullscreen.toggle();
					}}
					onClick={() => {
						if (mouseGesture.current) togglePlay();
					}}
					onDoubleClick={() => {
						if (mouseGesture.current) fullscreen.toggle();
					}}
				/>
				{!error ? <PlayerFeedback cue={cue} /> : null}
				{state.ended && !nextPart(stream) ? (
					<NextStream
						stream={stream}
						onOpen={(id) => {
							playNext = id;
						}}
					/>
				) : null}
				{opening || state.waiting ? (
					<div className="pointer-events-none absolute inset-0 grid place-items-center text-white/85">
						<Spinner size="lg" />
					</div>
				) : null}
				{/* On a small player the bar's own button is enough: this one would cover the picture. */}
				{!opening && !state.playing && !error ? (
					<button
						type="button"
						aria-label={t.player.play}
						onClick={(event) => {
							// The central play button disappears as soon as playback starts.
							if (event.currentTarget.matches(':focus-visible'))
								stage.current?.focus({ preventScroll: true });
							togglePlay();
						}}
						className="absolute top-1/2 left-1/2 grid size-14 -translate-x-1/2 @max-md:hidden -translate-y-1/2 place-items-center rounded-full bg-black/70 text-white media-press motion-safe:hover:scale-105 @md:size-20"
					>
						<Play fill="currentColor" className="ms-1 size-6 @md:size-[34px]" />
					</button>
				) : null}
				{error ? (
					// On a small player it shrinks, so it stays clear of the title above and the controls below.
					<div className="absolute inset-0 grid place-items-center bg-black/80 px-4 pt-6 pb-12 text-center text-white @md:p-6">
						<div className="flex max-w-md flex-col items-center gap-2.5 @md:gap-4">
							<p className="text-sm @md:text-md">
								{error === 'decode'
									? t.player.cantDecode
									: error === 'expired'
										? t.player.expiredLink
										: t.player.cantOpen}
							</p>
							{error === 'decode' && downloads.video ? (
								<a href={downloads.video} {...buttonProps({ variant: 'primary' })}>
									<Download size={16} />
									{t.player.downloadVideo} (MP4)
								</a>
							) : (
								<Button
									variant="primary"
									className="@max-md:text-sm @max-md:h-8 @max-md:px-3"
									onClick={() => void refresh()}
								>
									<RefreshCw size={16} />
									{t.player.reload}
								</Button>
							)}
						</div>
					</div>
				) : null}

				<StreamOverlay clock={clock} scrub={scrub} stream={stream} visible={overlay} clip={clip}>
					{clip ? (
						<PlayerButton
							label={t.moments.stop}
							onClick={() => {
								engine.current?.pause();
								leaveClip();
							}}
						>
							<Square size={18} fill="currentColor" />
						</PlayerButton>
					) : null}
					<Menu
						label={t.player.options}
						className="text-fg pointer-events-auto w-64 max-h-[calc(100dvh-5rem)]"
						trigger={(props) => (
							<PlayerButton label={t.player.options} {...props}>
								<Settings2 size={21} />
							</PlayerButton>
						)}
					>
						<MenuItem
							icon={<Gauge />}
							detail={`${formatNumber(speed)}×`}
							items={[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3].map((value) => (
								<MenuItem
									key={value}
									checked={value === speed}
									onSelect={() => {
										setSpeed(value);
									}}
								>
									{formatNumber(value)}×
								</MenuItem>
							))}
						>
							{t.player.speed}
						</MenuItem>
						<MenuItem
							icon={<AudioLines />}
							checked={compressor}
							onSelect={() => {
								setPrefs({ compressor: !compressor });
							}}
						>
							{t.player.compressor}
						</MenuItem>
						<MenuItem icon={<Camera />} disabled={opening || !!error} onSelect={() => void snapshot()}>
							{t.player.snapshot}
						</MenuItem>
						<MenuItem icon={<Link2 />} onSelect={() => void copyTime()}>
							{t.player.copyTime}
						</MenuItem>
						{document.pictureInPictureEnabled ? (
							<MenuItem
								icon={<PictureInPicture2 />}
								disabled={opening || !!error}
								onSelect={() => {
									void engine.current?.togglePictureInPicture().catch(() => {
										toast.error(t.player.pipFailed);
									});
								}}
							>
								{t.player.pip}
							</MenuItem>
						) : null}
					</Menu>
				</StreamOverlay>

				{/* Controls */}
				{/* The shade itself lets clicks through to the picture: only the bar and its buttons take them. */}
				<div
					className={`pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2 pt-8 pb-1 text-white player-fade @md:px-3 @md:pt-14 @md:pb-2 @2xl:px-5 @2xl:pb-3 ${overlay ? 'opacity-100 *:pointer-events-auto' : 'opacity-0 has-[:focus-visible]:opacity-100 has-[:focus-visible]:*:pointer-events-auto'}`}
				>
					<PlayheadTimeline
						clock={clock}
						scrub={scrub}
						duration={duration}
						buffered={buffered}
						chapters={stream.chapters}
						cuts={stream.cuts}
						activity={moments.activity.data}
						moments={moments.saved.data}
						clip={clip}
						preview={opening || state.waiting ? null : preview}
						onSeek={seekTo}
						onScrub={setScrub}
					/>
					<div className="mt-1 flex items-center gap-0.5 @sm:gap-1">
						<PlayerButton
							label={state.playing ? t.player.pause : t.player.play}
							shortcut="K"
							onClick={togglePlay}
						>
							{state.playing ? (
								<Pause size={24} fill="currentColor" />
							) : (
								<Play size={24} fill="currentColor" />
							)}
						</PlayerButton>
						<PlayerButton
							label={t.player.back}
							shortcut="ArrowLeft"
							className="@max-[36rem]:hidden"
							onClick={() => {
								seekBy(-5);
							}}
						>
							<RotateCcw size={21} />
						</PlayerButton>
						<PlayerButton
							label={t.player.forward}
							shortcut="ArrowRight"
							className="@max-[36rem]:hidden"
							onClick={() => {
								seekBy(5);
							}}
						>
							<RotateCw size={21} />
						</PlayerButton>
						<div className="flex items-center">
							<PlayerButton
								label={muted ? t.player.unmute : t.player.mute}
								shortcut="M"
								onClick={() => {
									adjustVolume(volume, !muted);
								}}
							>
								<VolumeIcon size={22} />
							</PlayerButton>
							<input
								type="range"
								aria-label={t.player.volume}
								className="volume-range hidden @min-[30rem]:block w-16 @min-[50rem]:w-24"
								min={0}
								max={1}
								step={0.01}
								value={muted ? 0 : volume}
								style={{ '--level': `${(muted ? 0 : volume) * 100}%` } as React.CSSProperties}
								onChange={(event) => {
									adjustVolume(event.target.valueAsNumber, false);
								}}
							/>
						</div>
						<PlayerButton
							label={compressor ? t.player.compressorOn : t.player.compressorOff}
							pressed={compressor}
							className="@max-[50rem]:hidden"
							onClick={() => {
								setPrefs({ compressor: !compressor });
							}}
						>
							<AudioLines size={21} />
						</PlayerButton>
						<span className="text-sm x-tabular ms-2 whitespace-nowrap text-white @max-[25rem]:hidden">
							<PlayheadTime clock={clock} scrub={scrub} />
							<span className="text-white/55 @max-[42rem]:hidden"> / {formatClock(duration)}</span>
						</span>
						<div className="flex-1" />
						{stream.chapters.length > 1 ? (
							<Chapters
								chapters={stream.chapters}
								duration={duration}
								clock={clock}
								scrub={scrub}
								open={chaptersOpen}
								setOpen={setChaptersOpen}
								onSeek={seekTo}
							/>
						) : null}
						{canDownload && downloads.video ? (
							<Menu
								label={t.player.download}
								className="text-fg w-72"
								trigger={(props) => (
									<PlayerButton label={t.player.download} {...props}>
										<Download size={21} />
									</PlayerButton>
								)}
							>
								<MenuItem icon={<FileVideo size={16} />} href={downloads.video} detail="MP4">
									{t.player.downloadVideo}
								</MenuItem>
								<MenuItem icon={<FileJson size={16} />} href={downloads.json} detail="JSON">
									{t.player.downloadChatJson}
								</MenuItem>
								<MenuItem icon={<FileText size={16} />} href={downloads.ass} detail="ASS">
									{t.player.downloadChatAss}
								</MenuItem>
								<MenuSeparator />
								<MenuItem
									icon={<Download size={16} />}
									onSelect={() => {
										downloadAll([downloads.video ?? '', downloads.ass]);
									}}
								>
									{t.player.downloadBoth}
								</MenuItem>
							</Menu>
						) : null}
						<PlayerButton
							label={t.player.snapshot}
							hint={t.player.frames}
							className="@max-[50rem]:hidden"
							onClick={() => void snapshot()}
						>
							<Camera size={21} />
						</PlayerButton>
						<PlayerButton
							label={chatHidden ? t.player.showChat : t.player.hideChat}
							shortcut="C"
							pressed={!chatHidden}
							onClick={toggleChat}
						>
							{chatHidden ? <MessageSquareOff size={21} /> : <MessageSquareText size={21} />}
						</PlayerButton>
						<PlayerButton
							label={fullscreen.active ? t.player.exitFullscreen : t.player.fullscreen}
							shortcut="F"
							onClick={fullscreen.toggle}
						>
							{fullscreen.active ? <Minimize size={21} /> : <Maximize size={21} />}
						</PlayerButton>
					</div>
				</div>
			</section>

			<aside
				aria-label={t.moments.chat + ' · ' + t.moments.title}
				inert={chatHidden}
				aria-hidden={chatHidden || undefined}
				className="relative min-h-0 min-w-0 flex-1 overflow-hidden"
			>
				<div className="border-line flex h-full min-h-0 flex-col border-t">
					<ReplayPanel
						data={moments}
						stream={stream}
						clock={clock}
						onSeek={seekToMs}
						onClip={playClip}
						download={canDownload ? downloads.video : null}
						expiresSoon={expiresSoon(stream, seen)}
					>
						{(ask) => (
							<ChatAtPlayhead
								clock={clock}
								streamId={stream.id}
								hasChat={stream.chat_messages > 0}
								active={!chatHidden}
								onSeek={seekToMs}
								{...ask}
							/>
						)}
					</ReplayPanel>
				</div>
			</aside>
		</div>
	);
}

type PlaybackCue = { kind: 'back' | 'forward' | 'volume'; value: number };

/** Show the destination, including when a skip reaches the start or end of the recording. */
function PlayerFeedback({ cue }: { cue: PlaybackCue | null }) {
	const t = useT();
	const [expired, setExpired] = useState<PlaybackCue | null>(null);
	useEffect(() => {
		if (!cue) return;
		const timer = window.setTimeout(() => {
			setExpired(cue);
		}, 900);
		return () => {
			window.clearTimeout(timer);
		};
	}, [cue]);
	const Icon = cue?.kind === 'back' ? RotateCcw : cue?.kind === 'forward' ? RotateCw : cue?.value ? Volume2 : VolumeX;
	return (
		<div
			role="status"
			aria-atomic="true"
			aria-hidden={cue === expired || undefined}
			className="playback-cue pointer-events-none absolute z-10 inline-flex items-center gap-1.5 rounded-sm bg-black/85 px-3 py-1.5 text-sm font-medium text-white x-tabular"
			data-kind={cue?.kind}
			data-active={cue !== expired || undefined}
		>
			{cue ? (
				<>
					<Icon size={16} aria-hidden />
					<span className="sr-only">{cue.kind === 'volume' ? t.player.volume : t.player.seek} </span>
					{cue.kind === 'volume' ? formatPercent(cue.value) : formatClock(cue.value)}
				</>
			) : null}
		</div>
	);
}

/** The timeline at the playhead, or where its handle is dragged: the only part of the controls that moves. */
function PlayheadTimeline({
	clock,
	scrub,
	...props
}: { clock: Clock; scrub: number | null } & Omit<Parameters<typeof Timeline>[0], 'time'>) {
	const time = useClock(clock);
	return <Timeline {...props} time={scrub ?? time} />;
}

/** The time played, drawn again when its second changes. */
function PlayheadTime({ clock, scrub }: { clock: Clock; scrub: number | null }) {
	const seconds = useClock(clock, Math.floor);
	return formatClock(scrub ?? seconds);
}

/** The chat at the playhead, in milliseconds. */
function ChatAtPlayhead({ clock, ...props }: { clock: Clock } & Omit<Parameters<typeof ChatPanel>[0], 'timeMs'>) {
	const timeMs = useClock(clock, (seconds) => Math.floor(seconds * 1000));
	return <ChatPanel {...props} timeMs={timeMs} />;
}

function PlayerButton({
	label,
	shortcut,
	hint = shortcut === 'ArrowLeft' ? '←' : shortcut === 'ArrowRight' ? '→' : shortcut,
	onClick,
	children,
	pressed,
	className = '',
	...props
}: {
	label: string;
	shortcut?: string;
	/** Under the label in its tip, when it isn't the shortcut. */
	hint?: string;
	onClick?: () => void;
	children: ReactNode;
	pressed?: boolean;
	className?: string;
} & Partial<MenuTriggerProps>) {
	return (
		<button
			type="button"
			{...props}
			aria-label={label}
			data-tip={label}
			data-tip-sub={hint}
			aria-keyshortcuts={shortcut}
			aria-pressed={pressed}
			onClick={onClick}
			className={`x-touch-target relative grid size-11 flex-none place-items-center rounded-full text-white/90 media-press hover:bg-white/15 hover:text-white aria-pressed:text-on-dark-accent ${className}`}
		>
			{children}
			{pressed ? <span className="absolute bottom-1 size-1 rounded-full bg-current" /> : null}
		</button>
	);
}

function Fact({ icon, children, className = '' }: { icon: ReactNode; children: ReactNode; className?: string }) {
	return (
		<span className={`inline-flex items-center gap-1.5 whitespace-nowrap ${className}`}>
			<span className="opacity-75">{icon}</span>
			{children}
		</span>
	);
}

/** Who and what, laid over the top of the picture. */
function StreamOverlay({
	clock,
	scrub,
	stream,
	visible,
	children,
	clip,
}: {
	stream: StreamDetail;
	visible: boolean;
	children: ReactNode;
	clip: Moment | null;
	clock: Clock;
	scrub: number | null;
}) {
	const t = useT();
	const login = stream.streamer_login;
	const quality = formatQuality(stream.height, stream.fps, stream.video_codec);
	return (
		<div
			// Leave the picture clickable around the channel links and playback menu.
			className={`pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-2.5 pt-2 pb-8 text-white player-fade @md:px-3 @md:pt-3 @md:pb-16 @2xl:px-5 @2xl:pt-4 ${visible ? 'opacity-100 [&_a]:pointer-events-auto [&_button]:pointer-events-auto' : 'opacity-0 has-[:focus-visible]:opacity-100 has-[:popover-open]:opacity-100'}`}
		>
			{/* On a small player: the title and who; the rest waits for room. */}
			<div className="flex items-center gap-3.5">
				<Link
					to="/$login"
					params={{ login }}
					aria-label={stream.streamer_name}
					className="grid size-11 flex-none place-items-center rounded-full transition-opacity hover:opacity-85 @md:size-12"
					data-x-scheme="dark"
					data-tip={stream.streamer_name}
				>
					<ChevronLeft className="@md:hidden x-flip-rtl" aria-hidden />
					<Avatar
						src={stream.streamer_avatar}
						name={stream.streamer_name}
						size={48}
						className="@max-md:hidden"
					/>
				</Link>
				<div className="min-w-0 flex-1">
					<h1 className="text-sm @md:text-md @2xl:text-xl truncate font-bold [text-shadow:0_1px_3px_rgb(0_0_0/0.5)]">
						{clip ? t.moments.clip + ' · ' + clip.title : stream.title || t.stream.untitled}
					</h1>
					<div className="text-sm mt-0.5 flex @md:flex-wrap items-center gap-x-4 gap-y-0.5 text-white/75">
						<Link
							to="/$login"
							params={{ login }}
							className="font-medium truncate text-white transition-opacity hover:opacity-80"
						>
							{stream.streamer_name}
						</Link>
						<span className="x-tabular shrink-0 @min-[25rem]:hidden">
							<PlayheadTime clock={clock} scrub={scrub} />
						</span>
						{stream.game ? (
							<Fact icon={<Gamepad2 size={15} />} className="@max-md:hidden">
								{stream.game}
							</Fact>
						) : null}
						<Fact icon={<CalendarDays size={15} />} className="@max-md:hidden">
							{formatDate(stream.started_at)}
						</Fact>
						{quality ? (
							<Fact icon={<MonitorPlay size={15} />} className="@max-2xl:hidden">
								{quality}
							</Fact>
						) : null}
					</div>
					{stream.error ? (
						<p className="text-sm text-on-dark-danger mt-1">
							{t.stream.error}: {stream.error}
						</p>
					) : null}
				</div>
				{children}
			</div>
		</div>
	);
}

/** The chapter playing at a time (ms), or -1 before the first and past the end. */
function chapterAt(chapters: StreamDetail['chapters'], ms: number, endMs: number): number {
	for (let index = chapters.length - 1; index >= 0; index--) {
		const chapter = chapters[index];
		if (chapter && ms >= chapter.at_ms) return ms < (chapters[index + 1]?.at_ms ?? endMs) ? index : -1;
	}
	return -1;
}

/** The broadcast's categories, each with its start and length; picking one jumps there. */
function Chapters({
	open,
	setOpen,
	...list
}: {
	chapters: StreamDetail['chapters'];
	duration: number;
	clock: Clock;
	scrub: number | null;
	open: boolean;
	setOpen: (open: boolean) => void;
	onSeek: (seconds: number) => void;
}) {
	const t = useT();
	return (
		<Popover
			label={t.player.chapters}
			className="text-fg w-104 p-0"
			open={open}
			onOpenChange={setOpen}
			trigger={(props) => (
				<PlayerButton label={t.player.chapters} pressed={open} {...props}>
					<ListVideo size={21} />
				</PlayerButton>
			)}
		>
			<ChapterList {...list} />
		</Popover>
	);
}

/** Drawn only while the list is open: closed, the button follows nothing. */
function ChapterList({
	chapters,
	duration,
	clock,
	scrub,
	onSeek,
}: Omit<Parameters<typeof Chapters>[0], 'open' | 'setOpen'>) {
	const t = useT();
	const close = useClose();
	const list = useRef<HTMLOListElement>(null);
	const playing = useClock(clock, (seconds) => chapterAt(chapters, (scrub ?? seconds) * 1000, duration * 1000));

	useEffect(() => {
		list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
	}, []);

	return (
		<div className="flex max-h-[min(34rem,60dvh)] flex-col">
			<div className="flex flex-none items-center justify-between px-4 pt-3 pb-2 text-sm font-bold">
				{t.player.chapters}
				<span className="text-fg-muted x-tabular">{chapters.length}</span>
			</div>
			<ol ref={list} className="min-h-0 overflow-y-auto overscroll-contain px-1.5 pb-1.5">
				{chapters.map((chapter, index) => {
					const end = chapters[index + 1]?.at_ms ?? duration * 1000;
					return (
						<li key={chapter.at_ms}>
							<button
								type="button"
								aria-current={index === playing ? 'true' : undefined}
								onClick={() => {
									onSeek(chapter.at_ms / 1000);
									close();
								}}
								className="hover:bg-hover aria-[current=true]:bg-accent-soft flex w-full items-center gap-3 rounded-sm p-2 text-start"
							>
								{chapter.game ? (
									<img
										src={boxArt(chapter.game)}
										alt=""
										loading="lazy"
										referrerPolicy="no-referrer"
										className="bg-raised-2 h-14 w-[2.625rem] flex-none rounded-xs object-cover"
									/>
								) : (
									<span className="bg-raised-2 grid h-14 w-[2.625rem] flex-none place-items-center rounded-xs">
										<MonitorPlay size={18} className="text-fg-muted" />
									</span>
								)}
								<span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
									<span className="truncate font-medium">{chapter.game ?? chapter.title}</span>
									{chapter.game && chapter.title ? (
										<span className="text-fg-muted truncate">{chapter.title}</span>
									) : null}
								</span>
								<span className="x-tabular flex flex-none flex-col items-end gap-0.5 text-sm">
									<span className="font-medium">{formatClock(chapter.at_ms / 1000)}</span>
									<span className="text-fg-muted">
										{formatDuration(Math.max(0, end - chapter.at_ms))}
									</span>
								</span>
							</button>
						</li>
					);
				})}
			</ol>
		</div>
	);
}

/** A broadcast still being recorded can't be watched yet: it opens once it ends. */
function StillRecording({ stream }: { stream: StreamDetail }) {
	const t = useT();
	const login = stream.streamer_login;
	return (
		<div className="grid min-h-[calc(100dvh-4rem-1px)] place-items-center px-4 py-10">
			<div className="flex max-w-md flex-col items-center gap-4 text-center">
				<Avatar src={stream.streamer_avatar} name={stream.streamer_name} size={72} live />
				<RecordingBadge state="recording" />
				<h1 className="text-xl font-bold">{stream.title || t.stream.untitled}</h1>
				<p className="text-md text-fg-faint">{t.stream.recordingLead}</p>
				<div className="mt-2 flex flex-wrap justify-center gap-2">
					<a
						href={`https://www.twitch.tv/${login}`}
						target="_blank"
						rel="noreferrer"
						{...buttonProps({ variant: 'primary' })}
					>
						{t.channel.watchOnTwitch}
					</a>
					<Link to="/$login" params={{ login }} {...buttonProps({ variant: 'secondary' })}>
						{stream.streamer_name}
					</Link>
				</div>
			</div>
		</div>
	);
}
