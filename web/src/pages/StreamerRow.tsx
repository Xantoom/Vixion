import { Link } from '@tanstack/react-router';
import { Eye, Film } from 'lucide-react';
import { useT } from '@/i18n';
import type { LibraryItem, Streamer } from '@/lib/api';
import { formatClock, formatDuration, formatNumber, formatRelative, formatShort } from '@/lib/format';
import { resumeAt, watched } from '@/lib/progress';
import { shortTitle } from '@/lib/streamTitle';
import { Avatar } from '@/ui/Avatar';
import { CaptureMark, WatchProgress } from '@/ui/MediaStatus';
import { StreamTile, TileMark } from '@/ui/StreamTile';

/** Twitch draws a new picture of a broadcast every five minutes. */
const PICTURE_LASTS = 5 * 60_000;

/** A streamer whose broadcasts are recorded: who and in what state, then the one in progress and the latest kept. */
export function StreamerRow({
	streamer,
	recordings,
	now,
}: {
	streamer: Streamer;
	/** Undefined until they are known. */
	recordings: LibraryItem[] | undefined;
	now: number;
}) {
	const t = useT();
	const { live, last_stream_at: last, recording, stopped } = streamer;
	return (
		<li className="streamer-row">
			<Link to="/$login" params={{ login: streamer.login }} className="streamer-who">
				<Avatar src={streamer.avatar_url} name={streamer.display_name} size={64} live={live !== null} />
				<span className="min-w-0">
					<span className="tile-name block">{streamer.display_name}</span>
					<span className={`block text-sm ${recording ? 'text-success' : 'text-fg-muted'}`}>
						{recording
							? t.streamers[recording.state === 'ad' ? 'recording' : recording.state]
							: live
								? t.streamers[stopped ? 'stopped' : 'paused']
								: last
									? t.channel.lastLive(formatRelative(last))
									: t.channel.notWatched}
					</span>
				</span>
			</Link>
			{live || recordings?.length ? (
				<ul className="streamer-strip">
					{live ? (
						<li>
							<LiveTile streamer={streamer} live={live} minute={Math.floor(now / PICTURE_LASTS)} />
						</li>
					) : null}
					{recordings?.map((item) => (
						<li key={item.id}>
							<RecordingTile item={item} />
						</li>
					))}
				</ul>
			) : recordings ? (
				<p className="self-center text-sm text-fg-muted">{t.streamers.nothingYet}</p>
			) : null}
		</li>
	);
}

/** The broadcast on air: what it shows right now. It opens the channel: it plays once it is over. */
function LiveTile({
	streamer,
	live,
	minute,
}: {
	streamer: Streamer;
	live: NonNullable<Streamer['live']>;
	/** Changes when Twitch has a newer picture. */
	minute: number;
}) {
	const t = useT();
	return (
		<StreamTile
			layout="own"
			eager
			channel={{ login: streamer.login, name: streamer.display_name }}
			title={live.title ?? ''}
			game={live.game}
			gameArt={live.game_art_url}
			src={`https://static-cdn.jtvnw.net/previews-ttv/live_user_${streamer.login}-640x360.jpg?t=${minute}`}
			fallback={<Film size={24} />}
			marks={
				<>
					{live.viewers === null ? null : (
						<TileMark
							tip={t.channel.viewers(formatNumber(live.viewers))}
							detail={t.streamers.liveSince(formatRelative(live.since))}
						>
							<Eye aria-hidden />
							<span aria-hidden>{formatShort(live.viewers)}</span>
							<span className="sr-only">{t.channel.viewers(formatNumber(live.viewers))}</span>
						</TileMark>
					)}
					<CaptureMark streamer={streamer} />
				</>
			}
		/>
	);
}

function RecordingTile({ item }: { item: LibraryItem }) {
	const t = useT();
	const seen = resumeAt(item);
	return (
		<StreamTile
			layout="own"
			recording={item.id}
			channel={{ login: item.login, name: item.name }}
			title={item.title}
			game={item.game}
			gameArt={item.game_art_url}
			note={formatRelative(item.started_at)}
			src={item.has_thumbnail ? `/api/streams/${item.id}/thumbnail` : null}
			fallback={<Film size={24} />}
			marks={
				<>
					<TileMark
						end
						tip={t.library.length(formatDuration(item.duration_ms))}
						detail={seen > 0 ? t.library.seenUntil(formatClock(seen)) : undefined}
					>
						{formatClock(item.duration_ms / 1000)}
					</TileMark>
					<WatchProgress value={watched(item)} />
				</>
			}
		/>
	);
}

/** A streamer nothing is recorded of: a face, and what they stream when on air. */
export function StreamerFace({ streamer }: { streamer: Streamer }) {
	const t = useT();
	const { live, last_stream_at: last } = streamer;
	return (
		<Link
			to="/$login"
			params={{ login: streamer.login }}
			className="streamer-face"
			data-tip={live ? shortTitle(live.title ?? '') || streamer.display_name : t.streamers.explain.disabled}
			data-tip-sub={live ? (live.game ?? undefined) : last ? t.channel.lastLive(formatRelative(last)) : undefined}
		>
			<Avatar src={streamer.avatar_url} name={streamer.display_name} size={64} live={live !== null} />
			<span className="tile-name max-w-full">{streamer.display_name}</span>
		</Link>
	);
}
