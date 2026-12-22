import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowDownUp, Eye, EyeOff, ListFilter, Plus, Radio, Search, Tv, X } from 'lucide-react';
import { Fragment, type ReactNode, useRef, useState } from 'react';
import { Button, IconButton, Menu, MenuItem, MenuSeparator, SearchField } from 'xantoom-design/react';
import { useT } from '@/i18n';
import type { Streamer } from '@/lib/api';
import { streamersQuery } from '@/lib/queries';
import { useCan } from '@/lib/session';
import { arrange, orders, parseShown, type Shown } from '@/lib/streamerList';
import { ChannelCard } from '@/ui/ChannelCard';
import { usePageTitle } from '@/ui/pageNavigation';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, LoadFailure } from '@/ui/States';
import { focusChannelSearch } from './ChannelSearch';

/** The home page: every streamer, who is monitored, who is on air and what is being recorded. */
export function StreamersPage() {
	const t = useT();
	usePageTitle(t.nav.streamers);
	const canManage = useCan('streamers.manage');
	const { data, dataUpdatedAt, isPending, error, refetch, isFetching } = useQuery(streamersQuery);
	const failure = error ? <LoadFailure error={error} retry={() => void refetch()} busy={isFetching} /> : null;

	return (
		<div className="page-edges home">
			{data?.length ? (
				<>
					{failure}
					<Channels streamers={data} at={dataUpdatedAt} />
				</>
			) : (
				<>
					<h1 className="sr-only">{t.streamers.title}</h1>
					{isPending ? (
						<PageLoading layout="cards" label={t.states.channels} />
					) : (
						(failure ?? (
							<EmptyState
								icon={Tv}
								title={t.streamers.emptyTitle}
								hint={canManage ? t.streamers.emptyHint : t.states.viewer}
							>
								{canManage ? (
									<Button variant="primary" onClick={focusChannelSearch}>
										<Plus />
										{t.search.add}
									</Button>
								) : null}
							</EmptyState>
						))
					)}
				</>
			)}
		</div>
	);
}

function Channels({ streamers, at }: { streamers: Streamer[]; at: number }) {
	const t = useT();
	const shown = parseShown(useSearch({ from: '/' }));
	const navigate = useNavigate({ from: '/' });
	const [text, setText] = useState('');
	const filterButton = useRef<HTMLButtonElement>(null);
	const found = arrange(streamers, shown, text);
	const onAir = shown.live ? 0 : found.filter((s) => s.live).length;

	/** The cards glide to their new place (`glide` in app.css). */
	const show = (search: Shown) => {
		void navigate({ search, replace: true, resetScroll: false, viewTransition: { types: ['glide'] } });
	};
	const { live, monitored, ...order } = shown;
	const withLive = (on: boolean): Shown => ({
		...order,
		...(monitored === undefined ? {} : { monitored }),
		...(on ? { live: true } : {}),
	});
	const withMonitored = (side: boolean | undefined): Shown => ({
		...order,
		...(live ? { live } : {}),
		...(side === undefined ? {} : { monitored: side }),
	});
	const filters = [
		{
			key: 'live',
			icon: <Radio />,
			label: t.streamers.live,
			on: live === true,
			count: streamers.filter((s) => s.live).length,
			toggled: withLive(!live),
		},
		{
			key: 'monitored',
			icon: <Eye />,
			label: t.streamers.monitored,
			on: monitored === true,
			count: streamers.filter((s) => s.monitored).length,
			toggled: withMonitored(monitored === true ? undefined : true),
		},
		{
			key: 'unmonitored',
			icon: <EyeOff />,
			label: t.streamers.unmonitored,
			on: monitored === false,
			count: streamers.filter((s) => !s.monitored).length,
			toggled: withMonitored(monitored === false ? undefined : false),
		},
	];
	const active = filters.filter(({ on }) => on);
	const sort = shown.sort ?? 'name';

	return (
		<>
			<header className="home-head">
				<h1 aria-live="polite">{t.streamers.count(found.length)}</h1>
				{onAir > 0 || active.length > 0 ? (
					<div className="home-chips">
						{onAir > 0 ? (
							<button
								type="button"
								className="home-live"
								onClick={() => {
									show(withLive(true));
									filterButton.current?.focus({ preventScroll: true });
								}}
							>
								{t.streamers.onAirNow(onAir)}
							</button>
						) : null}
						{active.map(({ key, label, toggled }) => (
							<span key={key} className="x-chip">
								{label}
								<button
									type="button"
									aria-label={t.common.removeItem(label)}
									onClick={() => {
										show(toggled);
										filterButton.current?.focus({ preventScroll: true });
									}}
								>
									<X aria-hidden />
								</button>
							</span>
						))}
					</div>
				) : null}
				<div className="home-tools">
					<NameFilter text={text} setText={setText} />
					<Menu
						label={t.streamers.filter}
						className="home-filters"
						trigger={(props) => (
							<Button {...props} ref={filterButton} variant="ghost" aria-label={t.streamers.filter}>
								<ListFilter />
								<span>{t.streamers.filter}</span>
							</Button>
						)}
					>
						{filters.map(({ key, icon, label, on, count, toggled }) => (
							<Fragment key={key}>
								{/* On air is one question, the monitoring another. */}
								{key === 'monitored' ? <MenuSeparator /> : null}
								<CheckItem
									icon={icon}
									on={on}
									count={count}
									onSelect={() => {
										show(toggled);
									}}
								>
									{label}
								</CheckItem>
							</Fragment>
						))}
					</Menu>
					<Menu
						label={t.filters.sort}
						trigger={(props) => (
							<Button
								{...props}
								variant="ghost"
								aria-label={`${t.filters.sort} ${t.streamers.sorts[sort]}`}
							>
								<ArrowDownUp />
								<span>{t.streamers.sorts[sort]}</span>
							</Button>
						)}
					>
						{orders.map((value) => (
							<MenuItem
								key={value}
								checked={value === sort}
								onSelect={() => {
									const { sort: _, ...rest } = shown;
									show(value === 'name' ? rest : { ...rest, sort: value });
								}}
							>
								{t.streamers.sorts[value]}
							</MenuItem>
						))}
					</Menu>
				</div>
			</header>
			{found.length > 0 ? (
				<ul className="channels">
					{found.map((streamer) => (
						<ChannelCard key={streamer.id} streamer={streamer} at={at} />
					))}
				</ul>
			) : (
				<EmptyState title={t.streamers.noMatches}>
					<Button
						onClick={() => {
							setText('');
							show(order);
						}}
					>
						{t.streamers.showAll}
					</Button>
				</EmptyState>
			)}
		</>
	);
}

/** One of several filters that add up: the menu stays open to choose another. */
function CheckItem({
	icon,
	on,
	count,
	onSelect,
	children,
}: {
	icon: ReactNode;
	on: boolean;
	count: number;
	onSelect: () => void;
	children: ReactNode;
}) {
	return (
		<button
			type="button"
			role="menuitemcheckbox"
			aria-checked={on}
			tabIndex={-1}
			className="x-menu-item"
			onClick={onSelect}
		>
			{icon}
			<span className="x-truncate">{children}</span>
			<span data-detail="">{count}</span>
		</button>
	);
}

/** A magnifier that turns into a field, and back once the field is left empty. */
function NameFilter({ text, setText }: { text: string; setText: (text: string) => void }) {
	const t = useT();
	const [open, setOpen] = useState(false);
	const glass = useRef<HTMLButtonElement>(null);
	if (!open && !text)
		return (
			<IconButton
				ref={glass}
				label={t.streamers.byName}
				onClick={() => {
					setOpen(true);
				}}
			>
				<Search />
			</IconButton>
		);
	return (
		<SearchField
			className="home-name"
			label={t.streamers.byName}
			placeholder={t.streamers.name}
			clearLabel={t.common.clearSearch}
			value={text}
			onChange={setText}
			// Pressing the magnifier asked for it.
			autoFocus
			onBlur={() => {
				setOpen(false);
			}}
			onKeyDown={(event) => {
				if (event.key !== 'Escape') return;
				setText('');
				setOpen(false);
				requestAnimationFrame(() => glass.current?.focus());
			}}
		/>
	);
}
