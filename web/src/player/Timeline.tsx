import {
	memo,
	type KeyboardEvent as ReactKeyboardEvent,
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { useT } from '@/i18n';
import type { StreamDetail } from '@/lib/api';
import { formatClock, formatDuration, formatNumber } from '@/lib/format';
import { boxArt } from '@/lib/twitch';
import type { Moment } from './moments';
import type { Preview } from './preview';

const Activity = memo(function Activity({ counts }: { counts: number[] }) {
	const t = useT();
	const high = Math.max(1, ...counts);
	const bars = counts
		.map((count, i) => (count ? `M${i + 0.5} 24V${24 - Math.max(2, Math.sqrt(count / high) * 23)}` : ''))
		.join('');
	return (
		<svg
			role="img"
			aria-label={t.moments.activity}
			preserveAspectRatio="none"
			viewBox={`0 0 ${counts.length} 24`}
			className="pointer-events-none absolute bottom-1/2 h-6 w-full text-on-dark-accent opacity-80"
		>
			<path d={bars} stroke="currentColor" strokeWidth="0.84" fill="none" />
		</svg>
	);
});

const Markers = memo(function Markers({ moments, duration }: { moments: Moment[]; duration: number }) {
	return (
		<>
			{moments.map((item) => (
				<span
					key={item.id}
					aria-hidden
					className="pointer-events-none absolute top-1/2 mt-1 h-1 min-w-1 rounded-xs bg-white"
					style={{
						left: `${(item.start_ms / duration) * 100}%`,
						width: item.end_ms ? `${((item.end_ms - item.start_ms) / duration) * 100}%` : undefined,
					}}
				/>
			))}
		</>
	);
});

type Chapter = StreamDetail['chapters'][number];

interface Segment {
	start: number;
	end: number;
	chapter: Chapter | null;
}

/**
 * The player's timeline, cut where the broadcast changed category or title. Touch previews the target
 * before committing a single seek on release. Mouse presses still seek immediately. Hovering
 * shows the time and the chapter under the pointer.
 */
export function Timeline({
	duration,
	time,
	buffered = 0,
	chapters,
	cuts,
	activity,
	moments,
	clip,
	preview,
	onSeek,
	onScrub,
}: {
	duration: number;
	time: number;
	/** End of the buffered range covering the playhead, in seconds. */
	buffered?: number;
	chapters: Chapter[];
	/** Where the broadcast is missing: (video ms, ms missing). */
	cuts: [number, number][];
	activity: number[] | undefined;
	moments: Moment[] | undefined;
	clip: Moment | null;
	/** Pictures under the pointer, when the browser can decode the video. */
	preview: Preview | null;
	onSeek: (seconds: number) => void;
	/** The time under a dragged handle, or null when the drag ends. */
	onScrub: (seconds: number | null) => void;
}) {
	const t = useT();
	const bar = useRef<HTMLDivElement>(null);
	const [hover, setHover] = useState<{ x: number; at: number; width: number } | null>(null);
	const [dragging, setDragging] = useState(false);
	const pointer = useRef<number | null>(null);

	const segments = useMemo<Segment[]>(() => {
		if (duration <= 0) return [];
		const cuts = chapters.filter((chapter) => chapter.at_ms / 1000 < duration);
		if (cuts.length <= 1) return [{ start: 0, end: duration, chapter: cuts[0] ?? null }];
		return cuts.map((chapter, index) => ({
			start: index === 0 ? 0 : chapter.at_ms / 1000,
			end: Math.min(duration, (cuts[index + 1]?.at_ms ?? duration * 1000) / 1000),
			chapter,
		}));
	}, [chapters, duration]);

	const at = (clientX: number) => {
		const box = bar.current?.getBoundingClientRect();
		if (!box || box.width === 0) return 0;
		return Math.max(0, Math.min(1, (clientX - box.left) / box.width)) * duration;
	};

	const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!event.isPrimary || event.button !== 0 || duration <= 0 || pointer.current !== null) return;
		pointer.current = event.pointerId;
		event.currentTarget.setPointerCapture(event.pointerId);
		const target = at(event.clientX);
		setDragging(true);
		onScrub(target);
		if (event.pointerType === 'mouse') onSeek(target);
	};

	const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!event.isPrimary || (pointer.current !== null && event.pointerId !== pointer.current)) return;
		const target = at(event.clientX);
		const box = bar.current?.getBoundingClientRect();
		if (box) setHover({ x: event.clientX - box.left, at: target, width: box.width });
		if (pointer.current !== null) onScrub(target);
	};

	const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (pointer.current !== event.pointerId) return;
		pointer.current = null;
		setDragging(false);
		if (event.type === 'pointerup') onSeek(at(event.clientX));
		if (event.pointerType !== 'mouse') setHover(null);
		onScrub(null);
	};

	// A slider's keys: up and right go forward, as for any slider (not the volume, as elsewhere
	// on the player), Page keys a minute. Kept from the player's own shortcuts.
	const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		if (duration <= 0 || event.ctrlKey || event.metaKey || event.altKey) return;
		const steps: Record<string, number> = {
			ArrowRight: time + 5,
			ArrowUp: time + 5,
			ArrowLeft: time - 5,
			ArrowDown: time - 5,
			PageUp: time + 60,
			PageDown: time - 60,
			Home: 0,
			End: duration - 1,
		};
		const target = steps[event.key];
		if (target === undefined) return;
		event.preventDefault();
		event.stopPropagation();
		onSeek(Math.max(0, Math.min(duration, target)));
	};

	// The picture under the pointer, drawn when it comes; the last one stays until then.
	const picture = useRef<HTMLCanvasElement>(null);
	const [pictured, setPictured] = useState(false);
	const hoverAt = hover?.at ?? null;
	useEffect(() => {
		if (hoverAt === null || !preview) {
			preview?.cancel();
			return;
		}
		preview.request(hoverAt, (found) => {
			const canvas = picture.current;
			if (!found || !canvas) return;
			canvas.width = found.width;
			canvas.height = found.height;
			canvas.getContext('2d')?.drawImage(found, 0, 0);
			setPictured(true);
		});
	}, [hoverAt, preview]);

	const progress = duration > 0 ? Math.min(100, (time / duration) * 100) : 0;
	const marks = cuts.filter(([at]) => at / 1000 > 0 && at / 1000 < duration);
	// A cut under the pointer, within a few pixels.
	const nearCut =
		hover && duration > 0
			? marks.find(([at]) => Math.abs((at / 1000 / duration) * hover.width - hover.x) <= 6)
			: undefined;
	const count =
		hover && activity?.length && duration > 0
			? activity[Math.min(activity.length - 1, Math.floor((hover.at / duration) * activity.length))]
			: undefined;
	const moment =
		hover && duration > 0
			? moments?.find((item) => Math.abs(((item.start_ms / 1000 - hover.at) * hover.width) / duration) <= 5)
			: null;
	const hovered = hover ? segments.find((segment) => hover.at >= segment.start && hover.at < segment.end) : null;

	return (
		<div
			ref={bar}
			role="slider"
			tabIndex={0}
			aria-label={t.player.seek}
			aria-valuemin={0}
			aria-valuemax={Math.round(duration)}
			aria-valuenow={Math.round(time)}
			aria-valuetext={formatClock(time)}
			onKeyDown={onKeyDown}
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={finishDrag}
			onPointerCancel={finishDrag}
			onLostPointerCapture={finishDrag}
			onPointerLeave={(event) => {
				if (pointer.current !== null || !event.isPrimary) return;
				preview?.cancel();
				setHover(null);
				setPictured(false);
			}}
			data-dragging={dragging || undefined}
			className={`seek-track relative flex ${activity?.length ? 'h-12' : 'h-6'} w-full cursor-pointer touch-none items-center rounded-xs`}
		>
			{activity?.length ? <Activity counts={activity} /> : null}
			{moments?.length && duration > 0 ? <Markers moments={moments} duration={duration * 1000} /> : null}
			{clip?.end_ms && duration > 0 ? (
				<span
					className="absolute top-1/2 mt-1 h-1 rounded-xs bg-accent-fill"
					style={{
						left: `${clip.start_ms / (duration * 10)}%`,
						width: `${(clip.end_ms - clip.start_ms) / (duration * 10)}%`,
					}}
				/>
			) : null}
			<div className="seek-rail relative flex h-1 w-full gap-0.5">
				{segments.map((segment) => {
					const span = segment.end - segment.start;
					const filled = Math.max(0, Math.min(1, (time - segment.start) / (span || 1))) * 100;
					const loaded = Math.max(0, Math.min(1, (buffered - segment.start) / (span || 1))) * 100;
					const lit = hovered === segment;
					return (
						<div
							key={segment.start}
							className={`relative h-full overflow-hidden rounded-[1px] ${lit ? 'bg-white/55' : 'bg-white/30'}`}
							style={{ flexGrow: span, flexBasis: 0 }}
						>
							{loaded > filled ? (
								<div
									className="pointer-events-none absolute inset-y-0 left-0 bg-white/30"
									style={{ width: `${loaded}%` }}
								/>
							) : null}
							{/* One gradient across the whole bar: each chapter shows its own stretch of it. */}
							<div
								className="bg-accent-fill absolute inset-0"
								style={{
									clipPath: `inset(0 ${100 - filled}% 0 0)`,
									backgroundSize: `${(duration / (span || 1)) * 100}% 100%`,
									backgroundPosition: `${duration > span ? (segment.start / (duration - span)) * 100 : 0}% 0`,
								}}
							/>
						</div>
					);
				})}
			</div>
			{marks.map(([at, lost]) => (
				<span
					key={at}
					aria-hidden
					data-lost={lost}
					className="pointer-events-none absolute top-1/2 h-3 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-[1px] bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.55)] seek-cut"
					style={{ left: `${(at / 1000 / duration) * 100}%` }}
				/>
			))}
			<span
				className="timeline-thumb pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_1px_4px_rgb(0_0_0/0.5)]"
				style={{ left: `${progress}%` }}
			/>
			{hover ? (
				<div
					className="tooltip-in pointer-events-none absolute bottom-full mb-3 flex w-max max-w-72 -translate-x-1/2 flex-col overflow-hidden rounded-sm bg-black/85 text-white shadow-lg"
					style={{ left: Math.max(84, Math.min(hover.width - 84, hover.x)) }}
				>
					<canvas
						ref={picture}
						aria-hidden
						className={`aspect-video w-40 bg-black object-cover ${preview && pictured ? 'block' : 'hidden'}`}
					/>
					<div className="flex items-center gap-2.5 px-2.5 py-2">
						{hovered?.chapter?.game && segments.length > 1 && !(preview && pictured) ? (
							<img
								src={boxArt(hovered.chapter.game)}
								alt=""
								referrerPolicy="no-referrer"
								className="h-12 w-9 flex-none rounded-[3px] object-cover"
							/>
						) : null}
						<span className="flex min-w-0 flex-col">
							{segments.length > 1 && hovered?.chapter ? (
								<span className="text-sm max-w-36 truncate font-medium">
									{hovered.chapter.game ?? hovered.chapter.title}
								</span>
							) : null}
							{moment ? (
								<span className="text-sm max-w-40 truncate font-medium">{moment.title}</span>
							) : null}
							{count != null ? (
								<span className="text-sm text-on-dark-accent">
									{t.moments.activity} · {formatNumber(count)}
								</span>
							) : null}
							{nearCut ? (
								<span className="text-sm font-medium">{t.player.cut(formatDuration(nearCut[1]))}</span>
							) : null}
							<span className="text-sm x-tabular text-white/80">{formatClock(hover.at)}</span>
						</span>
					</div>
				</div>
			) : null}
		</div>
	);
}
