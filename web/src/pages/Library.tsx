import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Film, Heart, History, Clock, Bookmark, Play, ChevronRight, ClockAlert, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SearchField, Button, Options } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { api, type StreamSummary } from '@/lib/api';
import { formatClock, formatDate, formatDateTime } from '@/lib/format';
import { resumeAt, watched } from '@/lib/progress';
import { useCan, useMe } from '@/lib/session';
import { LibraryActions } from '@/ui/LibraryActions';
import { ArchiveBadges, WatchProgress } from '@/ui/MediaStatus';
import { usePageTitle } from '@/ui/pageNavigation';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, NoMatches, LoadFailure } from '@/ui/States';
import { TrashActions } from '@/ui/TrashActions';

type Item = StreamSummary & { login: string; name: string };
interface Page {
	items: Item[];
	more: boolean;
}
const views = ['all', 'resume', 'favorites', 'later', 'moments', 'history', 'trash'] as const;
type View = (typeof views)[number];

/** Keep the view when returning from playback. Free text stays out of the address. */
export function librarySearch(search: Record<string, unknown>): { view?: View } {
	const view = views.find((item) => item === search.view);
	return view && view !== 'all' ? { view } : {};
}

function Row({
	item,
	now,
	compact = false,
	moments = false,
	trashed = false,
}: {
	now: number;
	item: Item;
	compact?: boolean;
	moments?: boolean;
	trashed?: boolean;
}) {
	const t = useT();
	const progress = watched(item);
	const resume = resumeAt(item);
	const className = `group flex flex-1 items-center gap-3 sm:gap-4 min-w-0 rounded-sm ${compact ? '' : 'max-sm:basis-full max-[28rem]:grid max-[28rem]:grid-cols-[auto_minmax(0,1fr)] max-[28rem]:gap-y-2'}`;
	const content = (
		<>
			<div
				className={`relative grid aspect-video flex-none place-items-center overflow-hidden rounded-sm bg-raised-2 text-fg-muted ${compact ? 'w-28' : 'w-28 sm:w-36 @min-[41rem]:w-44'}`}
			>
				{item.has_thumbnail ? (
					<img
						className="absolute size-full object-cover"
						src={`/api/streams/${item.id}/thumbnail`}
						loading="lazy"
						alt=""
					/>
				) : (
					<Film size={20} />
				)}
				<WatchProgress value={progress} />
			</div>
			<div className={`min-w-0 flex-1 flex flex-col gap-1 ${compact ? '' : 'max-[28rem]:contents'}`}>
				<p
					className={`col-span-full row-start-1 recording-title line-clamp-2 ${trashed ? '' : 'group-hover:text-accent'}`}
				>
					{item.title || t.stream.untitled}
				</p>
				<div className="min-w-0 flex gap-x-3 gap-y-1 flex-wrap items-baseline text-sm text-fg-muted">
					<span className="truncate">{item.name}</span>
					<span className="x-tabular whitespace-nowrap">
						{resume > 0 ? `${formatClock(resume)} / ` : ''}
						{formatClock(item.duration_ms / 1000)}
					</span>
					{compact ? null : (
						<>
							<span>{formatDate(item.started_at, false)}</span>
							<span className="truncate">{item.game}</span>
						</>
					)}
				</div>
				{compact ? null : (
					<div className="col-span-full empty:hidden">
						{trashed ? (
							<span className="x-badge" data-tone="warning">
								<ClockAlert aria-hidden />
								{t.trash.until(formatDateTime(item.expires_at ?? now))}
							</span>
						) : (
							<ArchiveBadges now={now} stream={item} finished={progress === 1} />
						)}
					</div>
				)}
			</div>
		</>
	);
	return (
		<li className={`flex items-center gap-x-4 gap-y-2 max-sm:flex-wrap ${compact ? 'py-3' : '@container py-4'}`}>
			{trashed ? (
				<div className={className}>{content}</div>
			) : (
				<Link
					to="/$login/$id"
					params={{ login: item.login, id: String(item.id) }}
					data-tip={item.title || t.stream.untitled}
					data-tip-sub={item.name + ' · ' + formatClock(item.duration_ms / 1000)}
					hash={moments ? 'moments' : ''}
					className={className}
				>
					{content}
				</Link>
			)}
			{compact ? null : (
				<div className="ms-auto">
					{trashed ? <TrashActions stream={item} /> : <LibraryActions stream={item} showWatched />}
				</div>
			)}
		</li>
	);
}

export function ContinueWatching() {
	const t = useT();
	const me = useMe();
	const { data, dataUpdatedAt } = useQuery({
		queryKey: ['library', me.id, 'home'],
		queryFn: async () => api.get<Page>('/library?view=resume&limit=3'),
		staleTime: 0,
	});
	if (!data?.items.length) return null;
	return (
		<section>
			<h2 className="section-title mb-1">
				<Link
					to="/-/library"
					search={{ view: 'resume' }}
					className="inline-flex items-center gap-1 min-h-11 rounded-sm text-fg hover:text-accent"
				>
					{t.library.resume}
					<ChevronRight className="x-flip-rtl text-fg-muted" size={18} aria-hidden />
				</Link>
			</h2>
			<ul className="grid gap-x-6 grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))]">
				{data.items.map((item) => (
					<Row key={item.id} item={item} now={dataUpdatedAt} compact />
				))}
			</ul>
		</section>
	);
}

export function LibraryPage() {
	const t = useT();
	usePageTitle(t.library.title);
	const me = useMe();
	const view = useSearch({ from: '/-/library', select: (search: { view?: View }) => search.view ?? 'all' });
	const navigate = useNavigate({ from: '/-/library' });
	const setView = (value: View) => {
		void navigate({ search: value === 'all' ? {} : { view: value }, replace: true });
	};
	const canDelete = useCan('streams.delete');
	const options = views
		.filter((value) => value !== 'trash' || canDelete)
		.map((value) => ({
			value,
			label: value === 'moments' ? t.moments.library : value === 'trash' ? t.trash.title : t.library[value],
		}));
	const [search, setSearch] = useState('');
	const [q, setQ] = useState('');
	useEffect(() => {
		const timer = setTimeout(() => {
			setQ(search.trim());
		}, 220);
		return () => {
			clearTimeout(timer);
		};
	}, [search]);
	const list = useInfiniteQuery({
		queryKey: ['library', me.id, 'list', view, q],
		initialPageParam: 0,
		queryFn: async ({ pageParam }) =>
			api.get<Page>(`/library?view=${view}&q=${encodeURIComponent(q)}&offset=${pageParam}`),
		getNextPageParam: (last, _pages, offset) => (last.more ? offset + last.items.length : undefined),
		staleTime: 0,
	});
	const items = list.data?.pages.flatMap((page) => page.items) ?? [];
	const empty = {
		all: { icon: Film, title: t.library.empty, hint: t.library.hint },
		moments: { icon: Bookmark, title: t.moments.library, hint: t.moments.emptyLibrary },
		resume: { icon: Play, title: t.library.emptyResume },
		favorites: { icon: Heart, title: t.library.favorites, hint: t.library.emptyFavorites },
		later: { icon: Clock, title: t.library.later, hint: t.library.emptyLater },
		history: { icon: History, title: t.library.emptyHistory },
		trash: { icon: Trash2, title: t.trash.empty, hint: t.trash.hint },
	}[view];
	return (
		<div className="mx-auto max-w-[120rem] px-4 pt-6 pb-16 sm:px-6 sm:pt-10 x-stack" data-gap="6">
			<h1 className="page-title">{t.library.title}</h1>
			<div className="library-toolbar x-cluster">
				<Options
					className="max-xl:hidden"
					name="library-view"
					legend={t.library.title}
					value={view}
					options={options}
					onChange={setView}
				/>
				<select
					aria-label={t.library.title}
					className="x-select w-auto max-w-full xl:hidden"
					value={view}
					onChange={(event) => {
						setView(event.target.value as View);
					}}
				>
					{options.map(({ value, label }) => (
						<option key={value} value={value}>
							{label}
						</option>
					))}
				</select>
				<SearchField
					clearLabel={t.common.clearSearch}
					maxLength={128}
					className="flex-[1_1_16rem] min-w-0 xl:max-w-md xl:ms-auto"
					placeholder={t.library.search}
					label={t.library.search}
					value={search}
					onChange={setSearch}
				/>
			</div>
			<p role="status" className="x-visually-hidden">
				{items.length > 0 && !list.isFetching && !list.error && q === search.trim()
					? t.library.shown(items.length)
					: ''}
			</p>
			{list.isPending ? (
				<PageLoading layout="rows" label={t.states.library} />
			) : items.length ? (
				<ul className="library-results grid gap-x-10">
					{items.map((item) => (
						<Row
							key={item.id}
							item={item}
							now={list.dataUpdatedAt}
							moments={view === 'moments'}
							trashed={view === 'trash'}
						/>
					))}
				</ul>
			) : list.error ? null : q ? (
				<NoMatches
					title={t.channel.noMatches}
					reset={() => {
						setSearch('');
						setQ('');
					}}
				/>
			) : (
				<EmptyState {...empty}>
					{view === 'all' ? (
						<Link className="x-button" to="/">
							{t.nav.streamers}
						</Link>
					) : (
						<Button
							onClick={() => {
								setView('all');
							}}
						>
							{t.library.all}
						</Button>
					)}
				</EmptyState>
			)}
			{list.error ? (
				<LoadFailure
					error={list.error}
					busy={list.isFetching}
					retry={() => void (list.isFetchNextPageError ? list.fetchNextPage() : list.refetch())}
				/>
			) : list.hasNextPage ? (
				<Button
					className="self-center"
					busy={list.isFetchingNextPage}
					disabled={list.isFetching}
					onClick={() => void list.fetchNextPage()}
				>
					{t.library.more}
				</Button>
			) : null}
		</div>
	);
}
