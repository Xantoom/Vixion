import { Link } from '@tanstack/react-router';
import { useT } from '@/i18n';
import type { StreamDetail } from '@/lib/api';
import { formatClock, formatDate } from '@/lib/format';

/** Offered once the video is over: the channel's next recording, started only if chosen. */
export function NextStream({ stream, onOpen }: { stream: StreamDetail; onOpen: (id: number) => void }) {
	const t = useT();
	const next = stream.next;
	if (!next) return null;
	return (
		<Link
			to="/$login/$id"
			params={{ login: stream.streamer_login, id: String(next.id) }}
			onClick={(event) => {
				if (!event.ctrlKey && !event.metaKey && !event.shiftKey) onOpen(next.id);
			}}
			className="next-stream absolute end-3 bottom-36 z-10 flex w-80 max-w-[calc(100%-1.5rem)] items-center gap-3 rounded-md bg-black/85 p-2 text-white hover:bg-black @max-md:bottom-26 @max-md:w-64"
		>
			{next.has_thumbnail ? (
				<img
					src={`/api/streams/${next.id}/thumbnail`}
					alt=""
					className="aspect-video w-28 flex-none rounded-sm object-cover @max-md:w-16"
				/>
			) : null}
			<span className="min-w-0 text-sm">
				<span className="block text-white/75">{t.player.next}</span>
				<span className="line-clamp-2 font-medium [overflow-wrap:anywhere] @max-md:line-clamp-1">
					{next.title || t.stream.untitled}
				</span>
				<span className="block text-white/75 x-tabular @max-md:hidden">
					{formatDate(next.started_at)}, {formatClock(next.duration_ms / 1000)}
				</span>
			</span>
		</Link>
	);
}
