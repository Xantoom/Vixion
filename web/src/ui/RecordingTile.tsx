import { Film } from 'lucide-react';
import { memo } from 'react';
import { useT } from '@/i18n';
import type { StreamSummary } from '@/lib/api';
import { formatBytes, formatClock, formatDateFull, formatDuration, formatRelative } from '@/lib/format';
import { resumeAt, watched } from '@/lib/progress';
import { RecordingFlags, WatchProgress } from './MediaStatus';
import { RecordingMenu } from './RecordingMenu';
import { type Choice, StreamTile, type TileChannel, TileMark } from './StreamTile';

/** A finished recording, the same on every page. */
export const RecordingTile = memo(function RecordingTile({
	item,
	channel,
	own = false,
	layout = 'under',
	menu = false,
	trashed = false,
	moments = false,
	size = false,
	choice,
	now = 0,
}: {
	item: StreamSummary;
	channel: TileChannel;
	own?: boolean;
	layout?: 'under' | 'beside';
	/** With its actions; the home page is only for watching. */
	menu?: boolean;
	trashed?: boolean;
	/** Opens on its moments. */
	moments?: boolean;
	/** Says its size rather than its date, in a list sorted by it. */
	size?: boolean;
	choice?: Choice | null;
	/** To tell what expires soon. */
	now?: number;
}) {
	const t = useT();
	const seen = resumeAt(item);
	const progress = watched(item);
	return (
		<StreamTile
			opens={trashed ? 'nothing' : { recording: item.id, ...(moments ? { hash: 'moments' } : {}) }}
			channel={channel}
			own={own}
			layout={layout}
			title={item.title}
			game={item.game}
			gameArt={item.game_art_url}
			note={
				size ? (
					formatBytes(item.size_bytes)
				) : seen > 0 ? (
					t.library.left(formatDuration(item.duration_ms - seen * 1000))
				) : (
					<span data-tip={formatDateFull(item.started_at)}>{formatRelative(item.started_at)}</span>
				)
			}
			flags={menu ? <RecordingFlags stream={item} trashed={trashed} finished={progress === 1} now={now} /> : null}
			menu={menu ? <RecordingMenu stream={item} trashed={trashed} /> : null}
			choice={choice}
			src={item.has_thumbnail ? `/api/streams/${item.id}/thumbnail` : null}
			fallback={<Film size={24} />}
			marks={
				<>
					<TileMark
						end
						tip={t.library.length(formatDuration(item.duration_ms))}
						detail={[seen > 0 ? t.library.seenUntil(formatClock(seen)) : null, formatBytes(item.size_bytes)]
							.filter(Boolean)
							.join(', ')}
					>
						{formatClock(item.duration_ms / 1000)}
					</TileMark>
					<WatchProgress value={progress} />
				</>
			}
		/>
	);
});
