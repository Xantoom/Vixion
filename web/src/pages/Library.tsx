import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import {
	Film,
	Heart,
	History,
	Clock,
	Bookmark,
	Play,
	ChevronRight,
	ClockAlert,
	ListChecks,
	Trash2,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { SearchField, Button, IconButton, Options } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { api, type StreamSummary } from '@/lib/api';
import { formatBytes, formatClock, formatDate, formatDateTime, formatDuration, formatRelative } from '@/lib/format';
import { resumeAt, watched } from '@/lib/progress';
import { useCan, useMe } from '@/lib/session';
import { LibraryActions } from '@/ui/LibraryActions';
import { ActiveFilters, type Filters, LibraryFilters, parseFilters } from '@/ui/LibraryFilters';
import { ArchiveBadges, WatchProgress } from '@/ui/MediaStatus';
import { usePageTitle } from '@/ui/pageNavigation';
import { SelectionBar } from '@/ui/SelectionBar';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, NoMatches, LoadFailure } from '@/ui/States';
import { StreamTile, TileMark } from '@/ui/StreamTile';
import { TrashActions } from '@/ui/TrashActions';

type Item = StreamSummary & { login: string; name: string; avatar_url: string | null };
interface Page {
	items: Item[];
	more: boolean;
}
const views = ['all', 'resume', 'favorites', 'later', 'moments', 'history', 'trash'] as const;
type View = (typeof views)[number];

type Search = { view?: View } & Filters;

/** Keep the view and its filters when returning from playback. Free text stays out of the address. */
export function librarySearch(search: Record<string, unknown>): Search {
	const view = views.find((item) => item === search.view);
	return { ...(view && view !== 'all' ? { view } : {}), ...parseFilters(search) };
}

/** Choosing several recordings: whether this one is, and changing that. */
interface Choice {
	chosen: boolean;
	toggle: () => void;
}

function Row({
	item,
	now,
	moments = false,
	trashed = false,
	choice,
	onGame,
}: {
	now: number;
	item: Item;
	moments?: boolean;
	trashed?: boolean;
	choice?: Choice | null;
	onGame?: (game: string) => void;
}) {
	const t = useT();
	const progress = watched(item);
	const resume = resumeAt(item);
	const title = item.title || t.stream.untitled;
	// The title holds the only link (or the checkbox), stretched over the row: the category can be pressed beside it.
	const stretched = 'after:absolute after:inset-0 after:rounded-sm focus-visible:outline-none';
	return (
		<li className={`flex items-center gap-x-4 gap-y-2 ${choice ? '' : 'max-sm:flex-wrap'} @container py-4`}>
			{choice ? (
				<input
					type="checkbox"
					className="flex-none"
					id={`choose-${item.id}`}
					aria-label={t.selection.item(title)}
					checked={choice.chosen}
					onChange={choice.toggle}
				/>
			) : null}
			<div
				className={`group relative flex flex-1 items-center gap-3 sm:gap-4 min-w-0 rounded-sm has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-accent max-sm:basis-full max-[28rem]:grid max-[28rem]:grid-cols-[auto_minmax(0,1fr)] max-[28rem]:gap-y-2`}
			>
				<div
					className={`relative grid aspect-video flex-none place-items-center overflow-hidden rounded-sm bg-raised-2 text-fg-muted w-28 sm:w-36 @min-[41rem]:w-44`}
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
				<div className={`min-w-0 flex-1 flex flex-col gap-1 max-[28rem]:contents`}>
					<p className="col-span-full row-start-1 recording-title line-clamp-2">
						{choice ? (
							<label htmlFor={`choose-${item.id}`} className={`cursor-pointer ${stretched}`}>
								{title}
							</label>
						) : trashed ? (
							title
						) : (
							<Link
								to="/$login/$id"
								params={{ login: item.login, id: String(item.id) }}
								data-tip={title}
								data-tip-sub={item.name + ' · ' + formatClock(item.duration_ms / 1000)}
								hash={moments ? 'moments' : ''}
								className={`group-hover:text-accent ${stretched}`}
							>
								{title}
							</Link>
						)}
					</p>
					<div className="min-w-0 flex gap-x-3 gap-y-1 flex-wrap items-baseline text-sm text-fg-muted">
						<span className="truncate">{item.name}</span>
						<span className="x-tabular whitespace-nowrap">
							{resume > 0 ? `${formatClock(resume)} / ` : ''}
							{formatClock(item.duration_ms / 1000)}
						</span>
						<span>{formatDate(item.started_at, false)}</span>
						<span className="x-tabular whitespace-nowrap">{formatBytes(item.size_bytes)}</span>
						{item.game && onGame && !choice ? (
							<button
								type="button"
								className="relative z-1 min-w-0 truncate rounded-xs hover:text-accent hover:underline"
								data-tip={t.filters.game(item.game)}
								onClick={() => {
									onGame(item.game ?? '');
								}}
							>
								{item.game}
							</button>
						) : (
							<span className="truncate">{item.game}</span>
						)}
					</div>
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
				</div>
			</div>
			{choice ? null : (
				<div className="ms-auto">
					{trashed ? <TrashActions stream={item} /> : <LibraryActions stream={item} showWatched />}
				</div>
			)}
		</li>
	);
}

/** How many recordings stand beside the only one in progress: two rows of two, as tall as it is. */
const BESIDE = 4;

/**
 * The home page's recordings: those begun first, their progress on the picture, then the latest. A single recording
 * in progress is passed as `beside`: it takes the left half and they fill the right one, then go on below.
 */
export function HomeRecordings({ beside }: { beside?: ReactNode }) {
	const t = useT();
	const me = useMe();
	const resume = useQuery({
		queryKey: ['library', me.id, 'home'],
		queryFn: async () => api.get<Page>('/library?view=resume&limit=4'),
		staleTime: 0,
	});
	const latest = useQuery({
		queryKey: ['library', me.id, 'home-latest'],
		queryFn: async () => api.get<Page>('/library?limit=16'),
		staleTime: 0,
	});
	// Both at once: a recording doesn't change places while they load.
	const pending = resume.isPending || latest.isPending;
	const begun = resume.data?.items ?? [];
	const others = (latest.data?.items ?? []).filter((item) => !begun.some(({ id }) => id === item.id));
	const items = pending ? [] : [...begun, ...others].slice(0, 12);
	const title = (
		<h2 className="wall-title">
			<Link to="/-/library" className="inline-flex items-center gap-1 rounded-sm hover:text-accent">
				{t.library.toWatch}
				<ChevronRight className="x-flip-rtl text-fg-muted" size={18} aria-hidden />
			</Link>
		</h2>
	);
	const wall = (some: Item[]) => (
		<ul className="wall">
			{some.map((item) => (
				<li key={item.id}>
					<RecordingTile item={item} />
				</li>
			))}
		</ul>
	);
	if (!beside) {
		return items.length ? (
			<section className="x-stack">
				{title}
				{wall(items)}
			</section>
		) : null;
	}
	return (
		<div className="home-split">
			{beside}
			{items.length ? (
				<section className="x-stack">
					{title}
					{wall(items.slice(0, BESIDE))}
				</section>
			) : null}
			{items.length > BESIDE ? wall(items.slice(BESIDE)) : null}
		</div>
	);
}

function RecordingTile({ item }: { item: Item }) {
	const t = useT();
	return (
		<StreamTile
			recording={item.id}
			channel={{ login: item.login, name: item.name, avatar: item.avatar_url }}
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
						detail={resumeAt(item) > 0 ? t.library.seenUntil(formatClock(resumeAt(item))) : undefined}
					>
						{formatClock(item.duration_ms / 1000)}
					</TileMark>
					<WatchProgress value={watched(item)} />
				</>
			}
		/>
	);
}

export function LibraryPage() {
	const t = useT();
	usePageTitle(t.library.title);
	const me = useMe();
	const { view = 'all', ...filters } = useSearch({ from: '/-/library' }) as Search;
	const navigate = useNavigate({ from: '/-/library' });
	const setView = (value: View) => {
		setChosen(null);
		void navigate({ search: librarySearch({ ...filters, view: value }), replace: true });
	};
	const change = (patch: { [K in keyof Filters]: Filters[K] | undefined }) => {
		void navigate({ search: librarySearch({ view, ...filters, ...patch }), replace: true });
	};
	/** The recordings picked so far, or null when not choosing any. They stay picked while the list is filtered. */
	const [chosen, setChosen] = useState<StreamSummary[] | null>(null);
	const canKeep = useCan('streams.keep');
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
	const query = Object.entries(filters)
		.map(([key, value]) => `&${key}=${encodeURIComponent(value)}`)
		.join('');
	const list = useInfiniteQuery({
		queryKey: ['library', me.id, 'list', view, q, query],
		initialPageParam: 0,
		queryFn: async ({ pageParam }) =>
			api.get<Page>(`/library?view=${view}&q=${encodeURIComponent(q)}${query}&offset=${pageParam}`),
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
			{chosen ? (
				<SelectionBar
					chosen={chosen}
					shown={items}
					trashed={view === 'trash'}
					choose={setChosen}
					close={() => {
						setChosen(null);
					}}
				/>
			) : null}
			<div className={chosen ? 'hidden' : 'library-toolbar x-cluster'}>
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
					className="flex-[1_1_14rem] min-w-0 xl:max-w-md xl:ms-auto"
					placeholder={t.library.search}
					label={t.library.search}
					value={search}
					onChange={setSearch}
				/>
				<LibraryFilters value={filters} trashed={view === 'trash'} change={change} />
				{(canKeep || canDelete) && items.length > 0 ? (
					<IconButton
						label={t.selection.start}
						variant={undefined}
						onClick={() => {
							setChosen([]);
						}}
					>
						<ListChecks />
					</IconButton>
				) : null}
			</div>
			<ActiveFilters value={filters} change={change} />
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
							onGame={(game) => {
								change({ game });
							}}
							choice={
								chosen && {
									chosen: chosen.some(({ id }) => id === item.id),
									toggle: () => {
										setChosen(
											chosen.some(({ id }) => id === item.id)
												? chosen.filter(({ id }) => id !== item.id)
												: [...chosen, item],
										);
									},
								}
							}
						/>
					))}
				</ul>
			) : list.error ? null : q || filters.game || filters.days || filters.expiring ? (
				<NoMatches
					title={t.channel.noMatches}
					reset={() => {
						setSearch('');
						setQ('');
						change({ game: undefined, days: undefined, expiring: undefined });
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
