import { Link } from '@tanstack/react-router';
import { EyeOff, Play, TriangleAlert } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useT } from '@/i18n';
import type { Streamer } from '@/lib/api';
import { formatDuration, formatRelative } from '@/lib/format';
import { useNow } from '@/lib/now';
import { shortTitle } from '@/lib/streamTitle';
import { Avatar } from './Avatar';
import { travel } from './travel';

/** A streamer on the home page: who they are, what sets them apart right now, and one line on their last stream. */
export function ChannelCard({ streamer, at }: { streamer: Streamer; /** When this was read. */ at: number }) {
	const t = useT();
	const { login, display_name: name, live, recording } = streamer;
	const page = { to: '/$login', params: { login }, viewTransition: true, onClick: travel('face') } as const;
	return (
		<li
			className="channel"
			data-off={streamer.monitored ? undefined : ''}
			style={{ '--card': `card-${streamer.id}` } as CSSProperties}
		>
			<div className="channel-banner">
				{streamer.banner_url ? (
					<img
						src={streamer.banner_url}
						alt=""
						loading="lazy"
						decoding="async"
						referrerPolicy="no-referrer"
					/>
				) : streamer.avatar_url ? (
					// No banner on Twitch: the picture's own colours.
					<img
						data-stand-in
						src={streamer.avatar_url}
						alt=""
						loading="lazy"
						decoding="async"
						referrerPolicy="no-referrer"
					/>
				) : null}
			</div>
			<Mark streamer={streamer} at={at} />
			<Avatar src={streamer.avatar_url} name={name} size={72} live={live !== null} className="channel-face" />
			<div className="channel-words">
				<h2>
					<Link {...page}>{name}</Link>
				</h2>
				<p>
					{live?.title ? (
						// Over the card's own link only to show itself whole: the same page opens.
						<Link
							{...page}
							tabIndex={-1}
							onPointerEnter={(event) => {
								showWhole(event.currentTarget, live.title ?? '');
							}}
						>
							{shortTitle(live.title)}
						</Link>
					) : streamer.last_stream_at === null ? (
						t.streamers.noStream
					) : (
						t.streamers.lastStream(formatRelative(streamer.last_stream_at))
					)}
				</p>
			</div>
			{recording?.stream_id ? (
				<Link
					to="/$login/$id"
					params={{ login, id: String(recording.stream_id) }}
					state={{ play: true }}
					viewTransition
					className="channel-play"
					aria-label={`${t.streamers.fromStart}, ${name}`}
					data-tip={t.streamers.fromStart}
				>
					<Play fill="currentColor" aria-hidden />
				</Link>
			) : null}
		</li>
	);
}

/** A title that was cut or shortened shows whole under the pointer; one that fits has nothing more to say. */
function showWhole(words: HTMLElement, title: string) {
	// The invisible mark gets past the design system, which takes a tooltip repeating its element for a useless one.
	if (words.scrollWidth > words.clientWidth || words.textContent !== title) words.dataset.tip = `\u200b${title}`;
	else delete words.dataset.tip;
}

/** The one thing out of the ordinary, always in the same corner. Nothing when all is as usual. */
function Mark({ streamer, at }: { streamer: Streamer; at: number }) {
	const t = useT();
	const { recording, held } = streamer;
	if (recording)
		return (
			<span className="channel-mark" data-kind="recording" data-tip={t.streamers.explain[recording.state]}>
				<i aria-hidden />
				{recording.state === 'waiting' ? (
					t.streamers.waiting
				) : (
					<>
						<b>{t.streamers.recording}</b>
						<Length from={at - recording.duration_ms} />
					</>
				)}
			</span>
		);
	if (!streamer.monitored)
		return (
			<span className="channel-mark" data-kind="off" data-tip={t.streamers.unmonitoredHint}>
				<EyeOff aria-hidden />
				{t.streamers.notMonitored}
			</span>
		);
	if (!held) return null;
	return (
		<span className="channel-mark" data-kind="held" data-tip={t.streamers.held[held]}>
			<TriangleAlert aria-hidden />
			{t.streamers.paused}
			<span className="sr-only">{t.streamers.held[held]}</span>
		</span>
	);
}

/** How long it has been recorded, running. */
function Length({ from }: { from: number }) {
	const now = useNow();
	return <span>{formatDuration(Math.max(0, now - from))}</span>;
}
