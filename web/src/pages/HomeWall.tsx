import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronRight, Eye, Film } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { useT } from '@/i18n';
import { api, type LibraryItem, type LibraryPage, type Streamer } from '@/lib/api';
import { formatClock, formatDuration, formatNumber, formatRelative, formatShort } from '@/lib/format';
import { type Block, homeLines, type Kind, rows } from '@/lib/homeLayout';
import { resumeAt, watched } from '@/lib/progress';
import { useMe } from '@/lib/session';
import { CaptureMark, WatchProgress } from '@/ui/MediaStatus';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, LoadFailure } from '@/ui/States';
import { StreamTile, TileMark } from '@/ui/StreamTile';

type Layout = 'under' | 'beside';

/** Custom properties, which React's types leave out. */
const vars = (values: Record<`--${string}`, number>) => values as CSSProperties;

/** Twitch draws a new picture of a broadcast every five minutes. */
const PICTURE_LASTS = 5 * 60_000;

/** The pictures of the home page: what is being recorded, what to finish, and the latest recordings. */
export function HomeWall({
	recorded,
	anyOn,
	now,
}: {
	recorded: Streamer[];
	/** Whether any streamer is set to be recorded. */
	anyOn: boolean;
	now: number;
}) {
	const t = useT();
	const me = useMe();
	// A recording that ends joins the list: asked again when who is being recorded changes.
	const ids = recorded.map(({ id }) => id).toSorted((a, b) => a - b);
	const { data, error, isPending, isFetching, failureCount, refetch } = useQuery({
		queryKey: ['library', me.id, 'home', ids],
		queryFn: async () => {
			const [resume, latest] = await Promise.all([
				api.get<LibraryPage>('/library?view=resume&limit=4'),
				api.get<LibraryPage>('/library?limit=12'),
			]);
			const begun = new Set(resume.items.map(({ id }) => id));
			return { resume: resume.items, latest: latest.items.filter(({ id }) => !begun.has(id)) };
		},
		placeholderData: keepPreviousData,
		staleTime: 0,
	});
	// A library slow to answer doesn't hide what is being recorded.
	if (isPending && failureCount === 0) return <PageLoading layout="channels" label={t.states.library} />;

	const { resume = [], latest = [] } = data ?? {};
	const lines = homeLines(recorded.length, resume.length, latest.length);
	const minute = Math.floor(now / PICTURE_LASTS);
	const shown = { now: 0, resume: 0, latest: 0 };
	/** The next tiles of a kind: a second block goes on where the first one stopped. */
	const take = ({ of, count, form }: Block): ReactNode[] => {
		const from = shown[of];
		shown[of] += count;
		const layout = form === 'strip' || (form === 'side' && count < 4) ? 'beside' : 'under';
		// Out of twelve columns, which two, three and four pictures share alike.
		const sizes = form === 'side' ? (count < 4 ? Array<number>(count).fill(1) : [2, 2]) : rows(count);
		const spans = sizes.flatMap((size) => Array<number>(size).fill(12 / size));
		const span = (at: number) => vars({ '--span': spans[at] ?? 12 });
		return of === 'now'
			? recorded.slice(from, from + count).map((streamer, at) => (
					<li key={streamer.id} style={span(at)}>
						<NowTile streamer={streamer} minute={minute} layout={layout} />
					</li>
				))
			: { resume, latest }[of].slice(from, from + count).map((item, at) => (
					<li key={item.id} style={span(at)}>
						<RecordingTile item={item} layout={layout} />
					</li>
				));
	};
	return (
		<div className="home-wall">
			{lines.length === 0 && data ? (
				<EmptyState
					icon={Film}
					title={anyOn ? t.streamers.waitingTitle : t.streamers.noneTitle}
					hint={anyOn ? t.streamers.waitingHint : t.streamers.noneHint}
				/>
			) : null}
			{lines.map((line, index) => (
				<div
					key={line.map(({ of }) => of).join()}
					className="home-line"
					style={vars({
						'--columns': line.some(({ form }) => form === 'side')
							? 2
							: line.length > 1
								? line.reduce((sum, { count }) => sum + count, 0)
								: 1,
					})}
				>
					{line.map((block) => {
						const again = lines.slice(0, index).some((above) => above.some(({ of }) => of === block.of));
						const side = block.form === 'side';
						return (
							<section
								key={block.of}
								className="home-block"
								data-form={block.form}
								data-of={block.of}
								style={vars({ '--span': line.length > 1 && !side ? block.count : 1 })}
							>
								{again ? null : <Heading of={block.of} />}
								<ul data-count={block.count}>{take(block)}</ul>
							</section>
						);
					})}
				</div>
			))}
			{error ? <LoadFailure error={error} retry={() => void refetch()} busy={isFetching} /> : null}
		</div>
	);
}

function Heading({ of }: { of: Kind }) {
	const t = useT();
	if (of === 'now') return <h2 className="wall-title">{t.streamers.now}</h2>;
	return (
		<h2 className="wall-title">
			<Link
				to="/-/library"
				search={of === 'resume' ? { view: 'resume' } : {}}
				className="inline-flex items-center gap-1 rounded-sm hover:text-accent"
			>
				{of === 'resume' ? t.library.continue : t.library.latest}
				<ChevronRight className="x-flip-rtl text-fg-muted" size={18} aria-hidden />
			</Link>
		</h2>
	);
}

/** A broadcast being recorded: what it shows right now. It opens the channel: it plays once it is over. */
function NowTile({ streamer, minute, layout }: { streamer: Streamer; minute: number; layout: Layout }) {
	const t = useT();
	const { live } = streamer;
	return (
		<StreamTile
			layout={layout}
			eager
			channel={{ login: streamer.login, name: streamer.display_name }}
			title={live?.title ?? ''}
			game={live?.game ?? null}
			gameArt={live?.game_art_url ?? null}
			src={
				live
					? `https://static-cdn.jtvnw.net/previews-ttv/live_user_${streamer.login}-1280x720.jpg?t=${minute}`
					: null
			}
			fallback={<Film size={24} />}
			marks={
				<>
					{live?.viewers == null ? null : (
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

function RecordingTile({ item, layout }: { item: LibraryItem; layout: Layout }) {
	const t = useT();
	const seen = resumeAt(item);
	return (
		<StreamTile
			layout={layout}
			recording={item.id}
			channel={{ login: item.login, name: item.name }}
			title={item.title}
			game={item.game}
			gameArt={item.game_art_url}
			note={
				seen > 0
					? t.library.left(formatDuration(item.duration_ms - seen * 1000))
					: formatRelative(item.started_at)
			}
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
