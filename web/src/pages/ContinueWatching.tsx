import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronRight, Film } from 'lucide-react';
import { useT } from '@/i18n';
import { api, type LibraryPage } from '@/lib/api';
import { formatDuration } from '@/lib/format';
import { resumeAt, watched } from '@/lib/progress';
import { useMe } from '@/lib/session';
import { WatchProgress } from '@/ui/MediaStatus';
import { StreamTile } from '@/ui/StreamTile';

/** The recordings begun and not finished, last watched first. Nothing when there are none. */
export function ContinueWatching() {
	const t = useT();
	const me = useMe();
	const { data } = useQuery({
		queryKey: ['library', me.id, 'home'],
		queryFn: async () => api.get<LibraryPage>('/library?view=resume&limit=4'),
		staleTime: 0,
	});
	if (!data?.items.length) return null;
	return (
		<section className="x-stack">
			<h2 className="wall-title">
				<Link
					to="/-/library"
					search={{ view: 'resume' }}
					className="inline-flex items-center gap-1 rounded-sm hover:text-accent"
				>
					{t.library.continue}
					<ChevronRight className="x-flip-rtl text-fg-muted" size={18} aria-hidden />
				</Link>
			</h2>
			<ul className="continue">
				{data.items.map((item) => (
					<li key={item.id}>
						<StreamTile
							layout="beside"
							recording={item.id}
							channel={{ login: item.login, name: item.name }}
							title={item.title}
							game={item.game}
							gameArt={item.game_art_url}
							note={t.library.left(formatDuration(item.duration_ms - resumeAt(item) * 1000))}
							src={item.has_thumbnail ? `/api/streams/${item.id}/thumbnail` : null}
							fallback={<Film size={24} />}
							marks={<WatchProgress value={watched(item)} />}
							eager
						/>
					</li>
				))}
			</ul>
		</section>
	);
}
