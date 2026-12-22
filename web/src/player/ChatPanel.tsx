import { useQuery } from '@tanstack/react-query';
import { ArrowDown, Bookmark, Gem, Megaphone, Reply, Share2, Star, Sword, Video } from 'lucide-react';
import { type ReactNode, memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/i18n';
import { type ChatAssets, type ChatLine, api } from '@/lib/api';
import { formatClock, formatDate } from '@/lib/format';
import { usePrefs } from '@/stores/prefs';
import { Spinner } from '@/ui/Spinner';
import { badgeInfo, badgeLabel } from './badges';
import { fragments, nameColor, useChat } from './chat';
import { chatFilter } from './chatFilter';

/** Drawn while the channel's badge pictures load, or when Twitch has none. */
const FALLBACK: Record<string, { icon: ReactNode; className: string }> = {
	broadcaster: { icon: <Video size={12} strokeWidth={2.6} />, className: 'bg-live text-white' },
	moderator: { icon: <Sword size={12} strokeWidth={2.6} />, className: 'bg-twitch-moderator text-white' },
	vip: { icon: <Gem size={12} strokeWidth={2.6} />, className: 'bg-twitch-vip text-white' },
	subscriber: { icon: <Star size={12} strokeWidth={2.6} />, className: 'bg-fill-2 text-on-fill' },
};

type Assets = ChatAssets | undefined;

export function Badges({ line, assets }: { line: ChatLine; assets: Assets }) {
	const t = useT();
	if (!line.b) return null;
	const info = badgeInfo(line.bi);
	return (
		<>
			{line.b.split(',').map((entry) => {
				const slash = entry.indexOf('/');
				const set = slash > 0 ? entry.slice(0, slash) : entry;
				const version = slash > 0 ? entry.slice(slash + 1) : '';
				const [url, title] = assets?.badges[entry] ?? [];
				const label = badgeLabel(set, version, info, title, t.player.badges);
				if (url) {
					return (
						<img
							key={entry}
							src={url}
							alt={label}
							data-tip={label}
							data-tip-img={url}
							loading="lazy"
							referrerPolicy="no-referrer"
							className="me-1 inline-block size-[1.125rem] -translate-y-px align-middle"
						/>
					);
				}
				const fallback = FALLBACK[set];
				return fallback ? (
					<span
						key={entry}
						role="img"
						aria-label={label}
						data-tip={label}
						className={`me-1 inline-grid size-[1.125rem] -translate-y-px place-items-center rounded-xs align-middle ${fallback.className}`}
					>
						{fallback.icon}
					</span>
				) : null;
			})}
		</>
	);
}

function Emote({
	name,
	src,
	srcSet,
	big,
	from,
	square = false,
}: {
	name: string;
	src: string;
	srcSet?: string;
	big: string;
	from: string;
	/** Twitch's emotes are all square: their room is kept before they load, so lines don't move. */
	square?: boolean;
}) {
	return (
		<img
			src={src}
			srcSet={srcSet}
			alt={name}
			data-tip={name}
			data-tip-sub={from}
			data-tip-img={big}
			// Not lazy: only the lines at the playhead are drawn, and an emote showing up a frame
			// after its line pushes the lines around on every jump.
			referrerPolicy="no-referrer"
			// Sized by the text around it and overflowing the line a little, as on Twitch: the lines
			// keep their spacing whether or not they hold an emote. Never stretched, whatever room
			// it is given.
			className={`-my-[0.3em] inline-block h-[1.75em] max-w-full object-contain align-middle ${square ? 'w-[1.75em]' : 'w-auto'}`}
		/>
	);
}

const TWITCH_EMOTES = 'https://static-cdn.jtvnw.net/emoticons/v2';

/** Text with Twitch's emotes and GIFs (from the message's tags) and the channel's 7TV, BTTV and FFZ ones (by word). */
export function Message({ line, assets }: { line: ChatLine; assets: Assets }) {
	const words = assets?.emotes;
	return (
		<>
			{fragments(line.m ?? '', line.e, line.g).map((part, index) =>
				'gif' in part ? (
					<img
						// oxlint-disable-next-line no-array-index-key
						key={index}
						src={part.gif}
						alt={part.name}
						referrerPolicy="no-referrer"
						className="my-1 block h-24 max-w-full rounded-xs object-contain object-left"
					/>
				) : 'emote' in part ? (
					<Emote
						// oxlint-disable-next-line no-array-index-key
						key={index}
						name={part.name}
						// Drawn smaller than its larger files, never larger than its smallest: the 1x file
						// blown up on a screen scaled 125 % (most Windows laptops) is what looked blurry.
						src={`${TWITCH_EMOTES}/${part.emote}/default/dark/2.0`}
						srcSet={`${TWITCH_EMOTES}/${part.emote}/default/dark/2.0 1x, ${TWITCH_EMOTES}/${part.emote}/default/dark/3.0 2x`}
						big={`${TWITCH_EMOTES}/${part.emote}/default/dark/3.0`}
						square
						from="Twitch"
					/>
				) : words ? (
					// oxlint-disable-next-line no-array-index-key
					<span key={index}>
						{part.text.split(/(\s+)/).map((word, at) => {
							const emote = words[word];
							return emote ? (
								<Emote
									// oxlint-disable-next-line no-array-index-key
									key={at}
									name={word}
									src={emote[1]}
									big={emote[1]}
									from={emote[2]}
								/>
							) : (
								word
							);
						})}
					</span>
				) : (
					// oxlint-disable-next-line no-array-index-key
					<span key={index}>{part.text}</span>
				),
			)}
		</>
	);
}

/** The channel a shared chat's message was sent in, when it isn't this one. */
function Room({ line, assets }: { line: ChatLine; assets: Assets }) {
	const t = useT();
	if (!line.so) return null;
	const [name, picture] = assets?.rooms?.[line.so] ?? [];
	const label = t.player.sharedFrom(name);
	return picture ? (
		<img
			src={picture}
			alt={label}
			data-tip={label}
			loading="lazy"
			referrerPolicy="no-referrer"
			className="me-1 inline-block size-[1.125rem] -translate-y-px rounded-full align-middle"
		/>
	) : (
		<Share2 role="img" aria-label={label} data-tip={label} size={14} className="me-1 inline text-fg-muted" />
	);
}

function Name({ line, onAuthor }: { line: ChatLine; onAuthor: (login: string) => void }) {
	const t = useT();
	const name = line.n || line.u || '';
	// Names in another script (日本語) or spelled differently: the login is what Twitch's URL uses.
	const shown = line.n && line.u && line.n.toLowerCase() !== line.u ? `${line.n} (${line.u})` : name;
	const style = { '--x-color': nameColor(line) } as React.CSSProperties;
	const { u: login } = line;
	return login ? (
		<button
			type="button"
			data-tip={t.chat.messagesOf(shown)}
			className="x-readable inline text-start font-bold hover:underline"
			style={style}
			onClick={() => {
				onAuthor(login);
			}}
		>
			{name}
		</button>
	) : (
		<span className="x-readable font-bold" style={style}>
			{name}
		</span>
	);
}

const Line = memo(function Line({
	line,
	deleted,
	assets,
	onSeek,
	onAuthor,
	onBookmark,
}: {
	line: ChatLine;
	deleted: boolean;
	assets: Assets;
	onSeek: (ms: number) => void;
	onAuthor: (login: string) => void;
	onBookmark: (line: ChatLine) => void;
}) {
	const t = useT();
	const [revealed, setRevealed] = useState(false);
	const messageId = useId();
	const stamp = (
		<button
			type="button"
			data-chat-time=""
			aria-describedby={messageId}
			tabIndex={-1}
			aria-label={t.player.seekHere + ' · ' + formatClock(line.o / 1000)}
			onClick={() => {
				onSeek(line.o);
			}}
			data-tip={t.player.seekHere}
			data-tip-sub={formatDate(line.t)}
			className="text-fg-faint hover:text-accent x-tabular me-2 rounded-xs align-baseline pointer-coarse:-ms-1 pointer-coarse:px-1 pointer-coarse:py-1.5"
		>
			{formatClock(line.o / 1000)}
		</button>
	);
	if (line.k === 'n') {
		return (
			<li className="px-3 py-1">
				<div className="bg-accent-soft rounded-xs px-2.5 py-1.5 leading-relaxed">
					{stamp}
					<span id={messageId} className="text-accent font-medium">
						<Megaphone size={14} className="me-1.5 inline -translate-y-px" />
						{line.s || t.player.notice}
					</span>
					{line.m ? (
						<div className="mt-0.5">
							<Name line={line} onAuthor={onAuthor} />: <Message line={line} assets={assets} />
						</div>
					) : null}
				</div>
			</li>
		);
	}
	const action = line.k === 'a';

	return (
		<li className="chat-line hover:bg-raised relative px-3 py-0.5 leading-relaxed">
			{line.ri ? (
				<p className="flex items-center gap-1 text-sm text-fg-muted">
					<Reply size={12} aria-hidden className="flex-none" />
					<span className="truncate" title={line.rm}>
						<span className="x-visually-hidden">{t.player.replyTo} </span>
						{line.rn}: {line.rm}
					</span>
				</p>
			) : null}
			{stamp}
			<span id={messageId}>
				<Room line={line} assets={assets} />
				<Badges line={line} assets={assets} />
				<Name line={line} onAuthor={onAuthor} />
				{line.bt ? (
					<span className="ms-1 text-accent x-tabular" data-tip={t.player.badges.bits(line.bt)}>
						<Gem size={12} aria-hidden className="me-0.5 inline -translate-y-px" />
						{line.bt}
					</span>
				) : null}
				{action ? ' ' : <span className="text-fg-faint">: </span>}
				{deleted ? (
					// Kept by the recording: one click shows what was said, quietly.
					<button
						type="button"
						onClick={() => {
							setRevealed(!revealed);
						}}
						aria-expanded={revealed}
						data-tip={revealed ? t.player.hideDeleted : t.player.showDeleted}
						className={`text-fg-faint inline rounded-xs text-start ${revealed ? '' : 'italic hover:text-fg'}`}
					>
						{revealed && line.m ? (
							<Message line={line} assets={assets} />
						) : (
							<>&lt;{t.player.deletedMessage}&gt;</>
						)}
					</button>
				) : (
					<span className={action ? 'italic' : ''} style={action ? { color: nameColor(line) } : undefined}>
						<Message line={line} assets={assets} />
					</span>
				)}
			</span>
			{/* Shown on the line pointed at or focused, so that it takes no room and no tab stop. */}
			<button
				type="button"
				aria-label={t.chat.bookmark}
				data-tip={t.chat.bookmark}
				onClick={() => {
					onBookmark(line);
				}}
				className="chat-line-action bg-raised text-fg-muted hover:text-accent absolute end-2 top-0 grid size-7 place-items-center rounded-xs pointer-coarse:size-11"
			>
				<Bookmark size={16} aria-hidden />
			</button>
		</li>
	);
});

// x-lint-ignore small-text: the reader's own choice of size
const SIZES = { small: 'text-sm', normal: 'text-md', large: 'text-lg' };

/**
 * The chat as it was at the playhead: the last hundred lines, following the newest. Scrolling up
 * stops following and reveals older lines; a button brings the reader back down.
 */
export function ChatPanel({
	streamId,
	timeMs,
	onSeek,
	onAuthor,
	onBookmark,
	hasChat,
	active = true,
	recordedMs,
}: {
	streamId: number;
	timeMs: number;
	onSeek: (ms: number) => void;
	/** Asks for everything one person said. */
	onAuthor: (login: string) => void;
	onBookmark: (line: ChatLine) => void;
	hasChat: boolean;
	/** False when the chat column is collapsed: pauses network fetches until shown. */
	active?: boolean;
	/** While recording: how far the video goes for now. */
	recordedMs?: number | undefined;
}) {
	const t = useT();
	const enabled = hasChat && active;
	const { chatSize, hideBots: bots, hideCommands: commands, hidePeople: people } = usePrefs();
	const hidden = useMemo(() => chatFilter({ bots, commands, people }), [bots, commands, people]);
	const { data: assets } = useQuery({
		queryKey: ['chat-assets', streamId],
		queryFn: async () => api.get<ChatAssets>(`/streams/${streamId}/chat-assets`),
		staleTime: 60 * 60_000,
		enabled,
	});
	const { lines, loading, epoch, pin, showOlder } = useChat(streamId, timeMs, enabled, recordedMs);
	const instructions = useId();
	const scroller = useRef<HTMLDivElement>(null);
	const [following, setFollowing] = useState(true);
	const [lastEpoch, setLastEpoch] = useState(epoch);
	// A jump brings the panel back to the playhead.
	if (epoch !== lastEpoch) {
		setLastEpoch(epoch);
		setFollowing(true);
	}

	// Deletions and clears apply to lines already shown.
	const { visible, deleted } = useMemo(() => {
		const removed = new Set<string>();
		const cleared = new Map<string, number>();
		let clearedAll = -1;
		for (const line of lines) {
			if (line.k === 'd' && line.i) removed.add(line.i);
			if (line.k === 'x') {
				if (line.u) cleared.set(line.u, line.o);
				else clearedAll = line.o;
			}
		}
		const isDeleted = (line: ChatLine) =>
			(line.i !== undefined && removed.has(line.i)) ||
			line.o <= clearedAll ||
			(line.u !== undefined && (cleared.get(line.u) ?? -1) >= line.o);
		return {
			visible: lines.filter((line) => (line.k === 'm' || line.k === 'a' || line.k === 'n') && !hidden(line)),
			deleted: isDeleted,
		};
	}, [lines, hidden]);

	useLayoutEffect(() => {
		const element = scroller.current;
		if (element && following) element.scrollTop = element.scrollHeight;
	}, [visible, following, chatSize]);

	// Read on scroll and resize without re-subscribing on every line; kept before paint, so that a
	// resize in the same frame as a jump already knows the panel follows again.
	const latest = useRef({ lines, following, pin, showOlder });
	useLayoutEffect(() => {
		latest.current = { lines, following, pin, showOlder };
	});

	// Emotes and badges load after their lines and make them taller, and the panel itself changes
	// height (full screen, a phone turned, the window resized): it stays at the bottom.
	const content = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const element = scroller.current;
		const inner = content.current;
		if (!element || !inner) return;
		const observer = new ResizeObserver(() => {
			if (latest.current.following) element.scrollTop = element.scrollHeight;
		});
		observer.observe(inner);
		observer.observe(element);
		return () => {
			observer.disconnect();
		};
	}, []);

	useEffect(() => {
		const element = scroller.current;
		if (!element) return;
		let lastTop = element.scrollTop;
		const onScroll = () => {
			const current = latest.current;
			const top = element.scrollTop;
			const bottom = element.scrollHeight - top - element.clientHeight < 40;
			// Only the reader going up stops following. Lines and emotes that load at once (a jump,
			// resuming a recording) make the panel taller before it catches up: that is no reason.
			const wentUp = top < lastTop - 2;
			lastTop = top;
			const follow = current.following ? bottom || !wentUp : bottom;
			if (follow !== current.following) {
				setFollowing(follow);
				// Reading back: the lines stay put while new ones arrive below.
				current.pin(follow ? null : (current.lines[0] ?? null));
			}
			if (!follow && top < 300) current.showOlder();
		};
		element.addEventListener('scroll', onScroll, { passive: true });
		return () => {
			element.removeEventListener('scroll', onScroll);
		};
	}, []);

	return (
		<div className="relative flex min-h-0 flex-1 flex-col">
			<p id={instructions} className="x-visually-hidden">
				{t.player.chatKeys}
			</p>
			<div
				ref={scroller}
				role="region"
				aria-label={t.moments.chat}
				aria-describedby={visible.length ? instructions : undefined}
				tabIndex={visible.length ? 0 : undefined}
				onKeyDown={(event) => {
					if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
					const panel = event.currentTarget;
					if (event.key === 'Escape' && event.target !== panel) {
						event.preventDefault();
						panel.focus({ preventScroll: true });
						return;
					}
					if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
					// Keep hundreds of timestamps out of the tab order. Enter activates the focused button.
					const row = (event.target as HTMLElement).closest('li');
					const up = event.key === 'ArrowUp';
					const next = row
						? up
							? row.previousElementSibling
							: row.nextElementSibling
						: panel.querySelector(up ? 'li:last-child' : 'li:first-child');
					const stamp = next?.querySelector<HTMLButtonElement>('[data-chat-time]');
					if (!stamp) return;
					event.preventDefault();
					stamp.focus();
				}}
				className={`min-h-0 flex-1 focus-visible:-outline-offset-2 overflow-x-hidden overflow-y-auto overscroll-contain [overflow-wrap:anywhere] ${following ? '[overflow-anchor:none]' : '[overflow-anchor:auto]'}`}
			>
				<div ref={content} className="py-2">
					{!hasChat ? (
						<p className="text-sm text-fg-faint px-3 py-6 text-center">{t.player.noChat}</p>
					) : visible.length === 0 ? (
						<div className="text-sm text-fg-faint grid place-items-center px-3 py-6 text-center">
							{loading ? <Spinner /> : t.player.chatEmpty}
						</div>
					) : (
						<ul className={`flex flex-col ${SIZES[chatSize]}`}>
							{visible.map((line) => (
								<Line
									key={`${line.o}-${line.i ?? line.t}`}
									line={line}
									deleted={deleted(line)}
									assets={assets}
									onSeek={onSeek}
									onAuthor={onAuthor}
									onBookmark={onBookmark}
								/>
							))}
						</ul>
					)}
				</div>
			</div>
			{following ? null : (
				<button
					type="button"
					onClick={() => {
						scroller.current?.focus({ preventScroll: true });
						setFollowing(true);
						pin(null);
					}}
					className="reveal bg-tip text-tip-ink text-md absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-sm px-3.5 py-1.5 font-medium whitespace-nowrap shadow-lg"
				>
					<ArrowDown size={14} />
					{t.player.goLive}
				</button>
			)}
		</div>
	);
}
