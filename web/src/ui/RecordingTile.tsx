import { Film } from 'lucide-react';
import { memo } from 'react';
import { useT } from '@/i18n';
import type { StreamSummary } from '@/lib/api';
import { formatBytes, formatClock, formatDateFull, formatDuration, formatRelative } from '@/lib/format';
import { resumeAt, watched } from '@/lib/progress';
import { RecordingFlags, WatchProgress } from './MediaStatus';
import type { TileChannel } from './Picture';
import { QuickActions, RecordingMenu } from './RecordingMenu';
import { type Choice, StreamTile } from './StreamTile';

export const thumbnailOf = (item: StreamSummary) => (item.has_thumbnail ? `/api/streams/${item.id}/thumbnail` : null);

/** How long a recording lasts or, once begun, what is left of it. */
export function RecordingLength({ item }: { item: StreamSummary }) {
	const t = useT();
	const seen = resumeAt(item);
	return (
		<span data-tip={seen > 0 ? t.library.seenUntil(formatClock(seen)) : undefined}>
			{seen > 0
				? t.library.left(formatDuration(item.duration_ms - seen * 1000))
				: formatClock(item.duration_ms / 1000)}
		</span>
	);
}

/** A finished recording, the same on every page. */
export const RecordingTile = memo(function RecordingTile({
	item,
	channel,
	own = false,
	trashed = false,
	moments = false,
	choice,
	now = 0,
}: {
	item: StreamSummary;
	channel: TileChannel;
	own?: boolean;
	trashed?: boolean;
	/** Opens on its moments. */
	moments?: boolean;
	choice?: Choice | null;
	/** To tell what expires soon. */
	now?: number;
}) {
	const progress = watched(item);
	return (
		<StreamTile
			opens={trashed ? 'nothing' : { recording: item.id, ...(moments ? { hash: 'moments' } : {}) }}
			channel={channel}
			own={own}
			title={item.title}
			game={item.game}
			gameArt={item.game_art_url}
			note={
				<>
					<span data-tip={formatDateFull(item.started_at)}>{formatRelative(item.started_at)}</span>,{' '}
					{formatBytes(item.size_bytes)}
				</>
			}
			state={<RecordingFlags stream={item} trashed={trashed} finished={progress === 1} now={now} />}
			actions={trashed ? null : <QuickActions stream={item} />}
			menu={<RecordingMenu stream={item} trashed={trashed} />}
			choice={choice}
			src={thumbnailOf(item)}
			fallback={<Film size={24} />}
			length={<RecordingLength item={item} />}
			progress={<WatchProgress value={progress} />}
		/>
	);
});
