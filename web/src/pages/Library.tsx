import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Film, Heart, History, Clock, Bookmark, Play, ListChecks, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SearchField, Button, IconButton } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { api, type LibraryPage as LibraryList, type StreamSummary } from '@/lib/api';
import { useCan, useMe } from '@/lib/session';
import { ActiveFilters, type Filters, LibraryFilters, parseFilters } from '@/ui/LibraryFilters';
import { usePageTitle } from '@/ui/pageNavigation';
import { RecordingTile } from '@/ui/RecordingTile';
import { SelectionBar } from '@/ui/SelectionBar';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, NoMatches, LoadFailure } from '@/ui/States';

const views = ['all', 'resume', 'favorites', 'later', 'moments', 'history', 'trash'] as const;
type View = (typeof views)[number];
const icons = {
	all: Film,
	resume: Play,
	favorites: Heart,
	later: Clock,
	moments: Bookmark,
	history: History,
	trash: Trash2,
};

type Search = { view?: View } & Filters;

/** Keep the view and its filters when returning from playback. Free text stays out of the address. */
export function librarySearch(search: Record<string, unknown>): Search {
	const view = views.find((item) => item === search.view);
	return { ...(view && view !== 'all' ? { view } : {}), ...parseFilters(search) };
}

export function LibraryPage() {
	const t = useT();
	usePageTitle(t.library.title);
	const me = useMe();
	// Read again: the router also hands over whatever else the address holds, which the server refuses.
	const { view = 'all', ...filters } = librarySearch(useSearch({ from: '/-/library' }));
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
			api.get<LibraryList>(`/library?view=${view}&q=${encodeURIComponent(q)}${query}&offset=${pageParam}`),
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
		<div className="railed mx-auto max-w-[120rem] px-4 pt-4 pb-16 sm:px-6 sm:pt-6">
			<div className="rail max-lg:contents">
				<h1 className="wall-title max-lg:sr-only">{t.library.title}</h1>
				<nav aria-label={t.library.title} className="max-lg:hidden">
					<ul className="rail-links">
						{options.map(({ value, label }) => {
							const Icon = icons[value];
							return (
								<li key={value}>
									<Link
										to="/-/library"
										search={librarySearch({ ...filters, view: value })}
										replace
										activeOptions={{ exact: true, includeSearch: true }}
										className="x-navlink"
										aria-current={value === view ? 'page' : undefined}
										onClick={() => {
											setChosen(null);
										}}
									>
										<Icon size={18} />
										{label}
									</Link>
								</li>
							);
						})}
					</ul>
				</nav>
			</div>
			<div className="x-stack min-w-0" data-gap="6">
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
					<select
						aria-label={t.library.title}
						className="x-select w-auto max-w-full max-sm:flex-1 lg:hidden"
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
						className="flex-[1_1_14rem] min-w-0 max-sm:order-last max-sm:basis-full lg:max-w-md lg:me-auto"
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
					<PageLoading layout="channels" label={t.states.library} />
				) : items.length ? (
					<ul className="wall">
						{items.map((item) => (
							<li key={item.id}>
								<RecordingTile
									item={item}
									channel={{ login: item.login, name: item.name }}
									now={list.dataUpdatedAt}
									menu
									moments={view === 'moments'}
									trashed={view === 'trash'}
									size={filters.sort === 'largest'}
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
							</li>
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
		</div>
	);
}
