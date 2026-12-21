import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
	Bell,
	BellOff,
	Wifi,
	WifiOff,
	ArrowDown,
	SlidersHorizontal,
	RotateCcw,
	ScrollText,
	CircleAlert,
	CircleCheck,
	Info,
	OctagonAlert,
	Pause,
	Play,
	Trash2,
	Check,
} from 'lucide-react';
import { memo, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
	SearchField,
	IconButton,
	Button,
	Switch,
	SettingRow,
	Settings,
	Select,
	useConfirm,
} from 'xantoom-design/react';
import { useT } from '@/i18n';
import { alertText } from '@/lib/alerts';
import { type Alert, type LogEntry, api } from '@/lib/api';
import { blank, channel, predicate, type Filters } from '@/lib/events';
import { formatDateTime, formatRelative, formatNumber } from '@/lib/format';
import { useNow } from '@/lib/now';
import { useCan, useMe } from '@/lib/session';
import { useNotices } from '@/stores/notices';
import { PageLoading } from '@/ui/Spinner';
import { LoadFailure, NoMatches } from '@/ui/States';
import { toast } from '@/ui/Toasts';
import { NotFound } from './NotFound';
import { useLogFeed } from './useLogFeed';

const LEVEL_STYLE: Record<string, string> = {
	error: 'text-danger',
	warn: 'text-warning',
	info: 'text-fg-muted',
	debug: 'text-fg-faint',
	trace: 'text-fg-faint',
};

// Made once: a formatter costs far more to build than to use, and there are thousands of lines.
const CLOCK = new Intl.DateTimeFormat(undefined, {
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	hour12: false,
});
const DAY = new Intl.DateTimeFormat(undefined, { day: '2-digit', month: '2-digit' });

/** The hour, and the day too when it isn't today. */
function time(at: number): string {
	const date = new Date(at);
	const clock = CLOCK.format(date);
	if (date.toDateString() === new Date().toDateString()) return clock;
	return `${DAY.format(date)} ${clock}`;
}

function AlertText({ alert }: { alert: Alert }) {
	const t = useT();
	const { title, detail: more } = alertText(alert, t);
	const version = /^update:([\d.]+)$/.exec(alert.kind)?.[1];
	return (
		<>
			<p className="text-sm font-medium [overflow-wrap:anywhere]">{title}</p>
			{more ? <p className="text-sm text-fg-muted mt-1 font-mono [overflow-wrap:anywhere]">{more}</p> : null}
			{version ? (
				<a
					href={`https://github.com/Xantoom/Vixion/releases/tag/v${version}`}
					target="_blank"
					rel="noreferrer"
					className="text-sm text-accent hover:underline"
				>
					{t.logs.whatsNew}
				</a>
			) : null}
		</>
	);
}

/** One line of the console: drawn once, not again for each line that arrives after it. */
const LogRow = memo(function LogRow({ line, nearest }: { line: LogEntry; nearest: boolean }) {
	return (
		<div
			data-nearest={nearest || undefined}
			className="x-lazy data-nearest:bg-raised-2 data-nearest:font-medium flex flex-wrap gap-x-3 px-1 whitespace-pre-wrap sm:flex-nowrap"
		>
			<span
				className={nearest ? 'text-accent font-bold flex-none x-tabular' : 'text-fg-faint flex-none x-tabular'}
			>
				{time(line.at)}
			</span>
			<span className={`w-[5ch] flex-none uppercase ${LEVEL_STYLE[line.level] ?? ''}`}>{line.level}</span>
			<span className="min-w-0 [overflow-wrap:anywhere] max-sm:basis-full max-sm:pb-1">
				<span className="text-fg">{line.message}</span>
				{line.fields ? <span className="text-fg-faint"> {line.fields}</span> : null}

				<span className="text-fg-faint"> {line.target.replace(/^vixion::/, '')}</span>
			</span>
		</div>
	);
});

function NotificationSettings() {
	const t = useT();
	const l = t.logs;
	const manage = useCan('settings.manage');
	const [prefs, set] = useNotices();
	const now = useNow(1000);
	const muted = prefs.until > now;
	return (
		<div className="flex flex-col gap-3">
			<Settings title={l.personal} level={2}>
				<SettingRow label={l.severity} description={l.personalHint}>
					{(control) => (
						<Select
							{...control}
							value={prefs.level}
							onChange={(level) => {
								set({ level });
							}}
							options={[
								{ value: 'warning', label: l.warnings },
								{ value: 'error', label: l.errors },
								{ value: 'off', label: l.off },
							]}
						/>
					)}
				</SettingRow>
				<SettingRow label={l.banners} description={l.bannerHint}>
					{(control) => (
						<Switch
							{...control}
							checked={prefs.banners}
							disabled={prefs.level === 'off'}
							onChange={(banners) => {
								set({ banners });
							}}
						/>
					)}
				</SettingRow>
			</Settings>
			<div className="flex flex-wrap gap-3 items-center justify-between text-sm">
				<div className="flex flex-wrap items-center gap-2">
					<Button
						disabled={!muted && prefs.level === 'off'}
						onClick={() => {
							set({ until: muted ? 0 : Date.now() + 3600000 });
						}}
					>
						{muted ? <Bell size={16} /> : <BellOff size={16} />}
						{muted ? l.unmute : l.snooze}
					</Button>
					{muted ? (
						<span>
							{l.muted} {time(prefs.until)}
						</span>
					) : null}
				</div>
				{manage ? (
					<Link to="/admin/settings" className="text-accent hover:underline">
						{l.webhook}
					</Link>
				) : null}
			</div>
		</div>
	);
}

function Choices({
	title,
	value,
	options,
	onChange,
}: {
	title: string;
	value: string;
	options: [string, string][];
	onChange: (value: string) => void;
}) {
	const t = useT();
	return (
		<Select
			label={title}
			className="min-w-0"
			value={value}
			onChange={onChange}
			search={t.common.choiceSearch}
			options={options.map(([id, text]) => ({ value: id, label: text }))}
		/>
	);
}

function unique(values: (string | undefined)[]): [string, string][] {
	return [...new Set(values)]
		.filter((value): value is string => !!value)
		.sort()
		.map((v) => [v, v]);
}

function Advanced({
	filters,
	update,
	lines,
	alerts,
}: {
	filters: Filters;
	update: (changes: Partial<Filters>) => void;
	lines: LogEntry[];
	alerts: Alert[];
}) {
	const t = useT();
	const l = t.logs;
	const channels = useMemo(
		() => unique([filters.login, ...lines.map(channel), ...alerts.map(channel)]),
		[lines, alerts, filters.login],
	);
	const sources = useMemo(
		() => unique([filters.source, ...lines.map((line) => line.target)]),
		[lines, filters.source],
	);
	const kinds = unique([filters.kind, ...alerts.map((a) => a.kind.split(':')[0])]);
	return (
		<div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
			<Choices
				title={l.range}
				value={String(filters.minutes)}
				onChange={(v) => {
					update({ minutes: Number(v) });
				}}
				options={[
					['0', l.anyTime],
					['15', l.quarter],
					['60', l.hour],
					['1440', l.day],
					['10080', l.week],
				]}
			/>
			<Choices
				title={t.stats.channel}
				value={filters.login}
				onChange={(login) => {
					update({ login });
				}}
				options={[['', t.stats.all], ...channels]}
			/>
			<Choices
				title={l.kind}
				value={filters.kind}
				onChange={(kind) => {
					update({ kind });
				}}
				options={[['', l.all], ...kinds]}
			/>
			<Choices
				title={l.source}
				value={filters.source}
				onChange={(source) => {
					update({ source });
				}}
				options={[['', l.all], ...sources]}
			/>
		</div>
	);
}

export function LogsPage() {
	const can = useCan('logs.view');
	return can ? <Workspace /> : <NotFound forbidden />;
}

function Workspace() {
	const t = useT();
	const l = t.logs;
	const me = useMe();
	const now = useNow(10000);
	const feed = useLogFeed();
	const [prefs] = useNotices();
	const [advanced, setAdvanced] = useState(false);
	const [preferences, setPreferences] = useState(false);
	const [filters, setFilters] = useState(blank);
	const [context, setContext] = useState<Alert | null>(null);
	const [status, setStatus] = useState('open');
	const [limit, setLimit] = useState(5);
	const scroller = useRef<HTMLDivElement>(null);
	const following = useRef(true);
	const [jump, setJump] = useState(false);
	const [dialog, ask] = useConfirm();
	const client = useQueryClient();
	const query = useQuery({
		queryKey: ['alerts', me.id],
		queryFn: async () => api.get<Alert[]>('/alerts'),
		refetchInterval: 20_000,
	});
	const alerts = query.data ?? [];
	const deferred = useDeferredValue(filters);
	const reference = deferred.minutes ? now : 0;
	const matches = useMemo(() => predicate(deferred, reference), [deferred, reference]);
	const incidents = useMemo(
		() =>
			(query.data ?? []).filter((a) => {
				if (status !== 'all' && a.resolved !== (status === 'history')) return false;
				if (!deferred.search.trim()) return matches(a);
				const text = alertText(a, t);
				return matches(a, text.title + ' ' + (text.detail ?? ''));
			}),
		[query.data, matches, status, t, deferred.search],
	);
	const shown = useMemo(
		() =>
			feed.lines.filter(
				(line) => matches(line) && (context === null || Math.abs(line.at - context.created_at) <= 300000),
			),
		[feed.lines, matches, context],
	);
	const nearest = context
		? shown.reduce<LogEntry | undefined>(
				(best, line) =>
					!best || Math.abs(line.at - context.created_at) < Math.abs(best.at - context.created_at)
						? line
						: best,
				undefined,
			)
		: undefined;
	const criteria = Object.values(filters).some(Boolean);
	const extra = [filters.minutes, filters.kind, filters.login, filters.source].filter(Boolean).length;
	const update = (patch: Partial<Filters>) => {
		setFilters((current) => ({ ...current, ...patch }));
		setLimit(5);
		following.current = true;
	};
	const reset = () => {
		setFilters(blank);
		setContext(null);
		setStatus('open');
		setLimit(5);
		following.current = true;
	};
	const focus = (a: Alert) => {
		setFilters(blank);
		following.current = true;
		setContext(a);
		requestAnimationFrame(() => {
			scroller.current?.focus();
			scroller.current?.scrollIntoView({ block: 'center' });
		});
	};
	const close = async (a: Alert) => {
		if (
			!(await ask({
				title: l.dismissTitle,
				description: alertText(a, t).title + ' ' + l.dismissHint,
				confirm: l.dismiss,
				cancel: t.common.cancel,
			}))
		)
			return;
		try {
			await api.post('/alerts/' + a.id + '/dismiss');
			await client.invalidateQueries({ queryKey: ['alerts', me.id] });
		} catch (error) {
			toast.error(error);
		}
	};
	const clear = async () => {
		if (
			await ask({
				title: l.clear,
				description: l.clearHint,
				confirm: l.clear,
				cancel: t.common.cancel,
				tone: 'danger',
			})
		)
			feed.clear();
	};
	useLayoutEffect(() => {
		const box = scroller.current;
		if (box && following.current) {
			const match = box.querySelector<HTMLElement>('[data-nearest]');
			if (match) {
				box.scrollTop +=
					match.getBoundingClientRect().top -
					box.getBoundingClientRect().top -
					(box.clientHeight - match.offsetHeight) / 2;
			} else box.scrollTop = box.scrollHeight;
			setJump(false);
		}
	}, [shown]);
	return (
		<div className="grid grid-cols-[minmax(0,1fr)] gap-10 @min-[68rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
			{dialog}
			<div className="col-span-full flex flex-col gap-3">
				<div className="flex flex-wrap gap-2 items-center">
					<SearchField
						clearLabel={t.common.clearSearch}
						className="basis-full sm:flex-1 min-w-0"
						label={l.search}
						placeholder={l.search}
						value={filters.search}
						onChange={(search) => {
							update({ search });
						}}
					/>
					<select
						className="x-select w-auto max-sm:flex-1 min-w-0 max-sm:w-0 truncate"
						aria-label={l.severity}
						value={filters.level}
						onChange={(e) => {
							update({ level: e.target.value });
						}}
					>
						<option value="">
							{l.severity} · {l.all}
						</option>
						<option value="issues">{l.issues}</option>
						{Object.entries(l.levels).map(([v, text]) => (
							<option key={v} value={v}>
								{text}
							</option>
						))}
					</select>
					<IconButton
						label={l.advanced}
						aria-expanded={advanced}
						aria-pressed={advanced || extra > 0}
						onClick={() => {
							setAdvanced(!advanced);
						}}
					>
						<SlidersHorizontal size={18} />
					</IconButton>
					<IconButton
						label={t.common.notifications}
						aria-expanded={preferences}
						aria-pressed={preferences}
						onClick={() => {
							setPreferences(!preferences);
						}}
					>
						{prefs.until > now || prefs.level === 'off' ? <BellOff size={18} /> : <Bell size={18} />}
					</IconButton>
					{criteria || status !== 'open' || context !== null ? (
						<IconButton label={l.reset} onClick={reset}>
							<RotateCcw size={18} />
						</IconButton>
					) : null}
				</div>
				{advanced ? (
					<Advanced filters={filters} update={update} lines={feed.lines} alerts={alerts} />
				) : extra ? (
					<button
						type="button"
						className="text-sm text-accent text-start self-start min-h-8"
						onClick={() => {
							setAdvanced(true);
						}}
					>
						{l.advanced} ({extra})
					</button>
				) : null}
				{preferences ? <NotificationSettings /> : null}
			</div>
			<section className="flex flex-col gap-3">
				<div className="flex flex-wrap gap-2 items-center justify-between">
					<h2 className="section-title">
						{l.alerts} <span className="x-count">{formatNumber(incidents.length)}</span>
					</h2>
					<select
						aria-label={l.status}
						className="x-select w-auto"
						value={status}
						onChange={(e) => {
							setStatus(e.target.value);
							setLimit(5);
						}}
					>
						<option value="open">{l.open}</option>
						<option value="history">{l.history}</option>
						<option value="all">{l.all}</option>
					</select>
				</div>
				{query.isPending ? (
					<PageLoading />
				) : query.error ? (
					<LoadFailure error={query.error} busy={query.isFetching} retry={() => void query.refetch()} />
				) : incidents.length ? (
					<ul className="divide-line divide-y border-line border-y">
						{incidents.slice(0, limit).map((a) => (
							<li key={a.id} className="x-lazy flex gap-2 sm:gap-4 py-3 items-start">
								<span className="mt-1 shrink-0">
									{a.resolved ? (
										<CircleCheck size={18} className="text-success" />
									) : a.level === 'error' ? (
										<OctagonAlert size={18} className="text-danger" />
									) : a.level === 'warning' ? (
										<CircleAlert size={18} className="text-warning" />
									) : (
										<Info size={18} />
									)}
								</span>
								<div className="min-w-0 flex-1">
									<AlertText alert={a} />
									<div className="flex flex-wrap gap-x-3 text-fg-faint text-sm mt-1 [overflow-wrap:anywhere]">
										<time data-tip={formatDateTime(a.created_at)}>
											{formatRelative(a.created_at, now)}
										</time>
										<span>{a.kind}</span>
										<span>
											{a.level === 'error'
												? l.error
												: a.level === 'warning'
													? l.warning
													: l.levels.info}
										</span>
										{a.resolved ? <span>{l.resolved}</span> : null}
									</div>
								</div>
								<div className="flex shrink-0 flex-col sm:flex-row">
									<IconButton
										label={l.context}
										onClick={() => {
											focus(a);
										}}
									>
										<ScrollText size={17} />
									</IconButton>
									{!a.resolved ? (
										<IconButton label={l.dismiss} onClick={() => void close(a)}>
											<Check size={18} />
										</IconButton>
									) : null}
								</div>
							</li>
						))}
					</ul>
				) : criteria ? (
					<NoMatches reset={reset} />
				) : (
					<p role="status" className="flex items-center gap-2 text-sm text-fg-muted">
						{status === 'open' ? (
							<>
								<CircleCheck size={16} className="text-success" />
								{l.noAlerts}
							</>
						) : (
							l.noHistory
						)}
					</p>
				)}
				{incidents.length > limit ? (
					<Button
						className="self-start"
						onClick={() => {
							setLimit((n) => n + 20);
						}}
					>
						{l.more}
					</Button>
				) : null}
			</section>
			<section className="flex min-w-0 flex-col gap-3 @min-[68rem]:sticky @min-[68rem]:top-24 @min-[68rem]:self-start">
				<div className="flex items-center justify-between gap-2 flex-wrap">
					<div className="flex flex-wrap items-center gap-2">
						<h2 className="section-title">
							{l.console} <span className="x-count">{formatNumber(shown.length)}</span>
						</h2>
						<span
							className="x-badge whitespace-normal"
							data-tone={feed.paused ? 'warning' : feed.connected ? 'success' : 'danger'}
						>
							{feed.paused ? (
								<Pause aria-hidden />
							) : feed.connected ? (
								<Wifi aria-hidden />
							) : (
								<WifiOff aria-hidden />
							)}
							{feed.paused
								? feed.waiting
									? l.pausedWaiting(feed.waiting)
									: l.paused
								: feed.connected
									? l.live
									: l.disconnected}
						</span>
					</div>
					<div className="flex">
						{jump ? (
							<IconButton
								label={l.jump}
								onClick={() => {
									const box = scroller.current;
									if (box) box.scrollTop = box.scrollHeight;
								}}
							>
								<ArrowDown size={18} />
							</IconButton>
						) : null}
						<IconButton
							label={feed.paused ? l.resume : l.pause}
							aria-pressed={feed.paused}
							onClick={feed.toggle}
						>
							{feed.paused ? <Play size={16} /> : <Pause size={16} />}
						</IconButton>
						<IconButton label={l.clear} disabled={!feed.lines.length} onClick={() => void clear()}>
							<Trash2 size={16} />
						</IconButton>
					</div>
				</div>
				{context !== null ? (
					<div className="flex items-center gap-2 justify-between text-sm text-accent">
						<span className="min-w-0 [overflow-wrap:anywhere]">
							{context.kind} · {l.contextRange} {formatDateTime(context.created_at)}
						</span>
						<IconButton
							label={t.common.close}
							onClick={() => {
								setContext(null);
								following.current = true;
							}}
						>
							<RotateCcw size={16} />
						</IconButton>
					</div>
				) : null}
				{feed.failure ? (
					<Button className="self-start" onClick={feed.retry}>
						{t.common.retry}
					</Button>
				) : null}
				<div
					ref={scroller}
					tabIndex={0}
					role="region"
					aria-label={l.console}
					onScroll={(e) => {
						const el = e.currentTarget;
						following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
						setJump(!following.current);
					}}
					className="bg-stage rounded-md border border-line max-h-[min(65dvh,44rem)] min-h-40 overflow-auto px-3 sm:px-4 py-4 font-mono text-sm leading-relaxed"
				>
					{shown.length === 0 && criteria && !feed.loading && !feed.failure ? (
						<div className="font-sans">
							<NoMatches reset={reset} />
						</div>
					) : shown.length === 0 ? (
						<p className="text-fg-faint py-6 text-center font-sans text-sm">
							{feed.loading
								? t.common.loading
								: feed.failure
									? l.disconnected
									: context
										? l.missingContext
										: l.empty}
						</p>
					) : (
						shown.map((line) => (
							<LogRow key={line.id + '-' + line.at} line={line} nearest={line === nearest} />
						))
					)}
				</div>
				<p className="text-sm text-fg-faint">{l.limits}</p>
			</section>
		</div>
	);
}
