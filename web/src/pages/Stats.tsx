import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChartColumn, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Options } from 'xantoom-design/react';
import { useLocale, useT } from '@/i18n';
import { type Stats, api } from '@/lib/api';
import { compareNames, formatBytes, formatDuration, formatNumber } from '@/lib/format';
import { useCan, useMe } from '@/lib/session';
import { DAY, daily, rank, sum, type HistoryStats, type ChannelDay } from '@/lib/statistics';
import { Avatar } from '@/ui/Avatar';
import { DailyChart } from '@/ui/DailyChart';
import { ListSection } from '@/ui/ListSection';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, LoadFailure } from '@/ui/States';
import { NotFound } from './NotFound';

type Scope = 'channels' | 'viewer' | 'server';
type Report = { selection: [number, (value: number) => void]; data: Stats; history: HistoryStats; days: number };
type Formatter = (value: number) => string;

// Long periods need finer detail than whole days when comparing channels.
function duration(ms: number) {
	if (ms < 48 * 3600000) return formatDuration(ms);
	const minutes = Math.floor(ms / 60000);
	return formatNumber(Math.floor(minutes / 60)) + ' h ' + String(minutes % 60).padStart(2, '0');
}

export function StatsPage() {
	const t = useT();
	const can = useCan('stats.view');
	const me = useMe();
	const [days, setDays] = useState(30);
	const [scope, setScope] = useState<Scope>('channels');
	const channelMetric = useState(0);
	const serverMetric = useState(0);
	const [account, setAccount] = useState(me.id);
	const [channel, setChannel] = useState(0);
	const viewer = me.admin && scope === 'viewer' ? account : me.id;
	const current = useQuery({
		queryKey: ['stats'],
		queryFn: async () => api.get<Stats>('/stats'),
		enabled: can,
		refetchInterval: 30_000,
	});
	const history = useQuery({
		queryKey: ['history-stats', me.id, me.admin, days, viewer],
		queryFn: async () => api.get<HistoryStats>(`/stats/history?days=${days}&viewer=${viewer}`),
		enabled: can,
		refetchInterval: 60_000,
	});
	if (!can) return <NotFound forbidden />;
	const error = current.error ?? history.error;
	const report = current.data && history.data ? { data: current.data, history: history.data, days } : null;
	return (
		<div className="flex flex-col gap-6">
			<div className="flex flex-wrap gap-3 justify-between items-center border-b border-line pb-4">
				<Options
					legend={t.stats.title}
					name="scope"
					value={scope}
					onChange={setScope}
					options={[
						{ value: 'channels', label: t.stats.channels },
						{ value: 'viewer', label: t.stats.viewer },
						{ value: 'server', label: t.stats.server },
					]}
				/>
				<div className="flex gap-2 flex-wrap max-w-full">
					{scope === 'channels' && current.data ? (
						<select
							aria-label={t.stats.channel}
							className="x-select w-auto max-w-full"
							value={channel}
							onChange={(e) => {
								setChannel(Number(e.target.value));
							}}
						>
							<option value={0}>{t.stats.all}</option>
							{[...current.data.streamers]
								.sort((a, b) => compareNames(a.display_name, b.display_name))
								.map((s) => (
									<option key={s.id} value={s.id}>
										{s.display_name}
									</option>
								))}
						</select>
					) : null}
					{scope === 'viewer' && me.admin ? (
						<select
							className="x-select w-auto max-w-full"
							aria-label={t.stats.account}
							value={viewer}
							onChange={(e) => {
								setAccount(Number(e.target.value));
							}}
						>
							{history.data?.users.map((u) => (
								<option key={u.id} value={u.id}>
									{u.name}
								</option>
							))}
						</select>
					) : null}
					<select
						className="x-select w-auto"
						aria-label={t.stats.period}
						value={days}
						onChange={(e) => {
							setDays(Number(e.target.value));
						}}
					>
						{[7, 30, 90].map((n) => (
							<option key={n} value={n}>
								{t.common.days(n)}
							</option>
						))}
					</select>
				</div>
			</div>
			{error ? (
				<LoadFailure
					error={error}
					busy={current.isFetching || history.isFetching}
					retry={() => {
						void current.refetch();
						void history.refetch();
					}}
				/>
			) : !report ? (
				<PageLoading />
			) : scope === 'server' ? (
				<Server selection={serverMetric} {...report} />
			) : scope === 'viewer' ? (
				<Viewing {...report} />
			) : (
				<Channels selection={channelMetric} {...report} channel={channel} />
			)}
		</div>
	);
}

interface Metric {
	label: string;
	format: Formatter;
	values: (number | null)[];
	total: number | null;
}

/** Name the measure before its value, including when a chart has no samples. */
function MetricHeading({ label, value }: { label: string; value: string }) {
	return (
		<div className="flex flex-col gap-1">
			<h2 className="text-md [overflow-wrap:anywhere]">{label}</h2>
			<p className="metric-value">{value}</p>
		</div>
	);
}

function Trends({
	metrics,
	today,
	hint,
	empty,
	selection,
}: {
	selection: Report['selection'];
	metrics: Metric[];
	today: number;
	hint: string;
	empty: string;
}) {
	const t = useT().stats;
	const [index, setIndex] = selection;
	const metric = metrics[index] ?? metrics[0];
	if (!metric) return null;
	return (
		<section className="grid gap-6 md:grid-cols-[minmax(0,1fr)_18rem]">
			<div className="flex flex-col min-w-0 gap-3">
				<MetricHeading
					label={metric.label}
					value={metric.total == null ? t.noSample : metric.format(metric.total)}
				/>
				<DailyChart
					values={metric.values}
					today={today}
					label={metric.label}
					format={metric.format}
					empty={empty}
				/>
				<p className="reading-note text-fg-muted text-sm">{hint}</p>
			</div>
			<div role="group" aria-label={t.metric} className="flex flex-col gap-1">
				{metrics.map((m, i) => (
					<button
						type="button"
						key={m.label}
						aria-pressed={i === index}
						onClick={() => {
							setIndex(i);
						}}
						className="group flex flex-wrap items-center text-start gap-2 text-sm rounded-sm px-3 py-2.5 hover:bg-raised aria-pressed:bg-accent-soft aria-pressed:ring-1 aria-pressed:ring-accent aria-pressed:font-medium"
					>
						<ChartColumn size={16} className="shrink-0 text-fg-faint group-aria-pressed:text-accent" />
						<span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{m.label}</span>
						<strong className="x-tabular font-medium whitespace-nowrap">
							{m.total === null ? '—' : m.format(m.total)}
						</strong>
					</button>
				))}
			</div>
		</section>
	);
}

function Details({ title, rows }: { title: string; rows: [string, string][] }) {
	return (
		<section>
			<h2 className="text-md mb-2 [overflow-wrap:anywhere]">{title}</h2>
			<dl className="divide-line divide-y text-sm">
				{rows.map(([key, value]) => (
					<div key={key} className="flex justify-between gap-4 py-2.5">
						<dt className="text-fg-muted">{key}</dt>
						<dd className="font-medium x-tabular text-end [overflow-wrap:anywhere]">{value}</dd>
					</div>
				))}
			</dl>
		</section>
	);
}
function Ranking({
	title,
	measure,
	rows,
	format = duration,
}: {
	title: string;
	measure?: string;
	rows: [string, number][];
	format?: Formatter;
}) {
	const peak = rows[0]?.[1];
	if (!peak) return null;
	return (
		<section className="min-w-0">
			<h2 className="text-md mb-4">
				{title}
				{measure ? <span className="block text-sm text-fg-muted font-regular">{measure}</span> : null}
			</h2>
			<ol className="flex flex-col gap-4 text-sm">
				{rows.slice(0, 7).map(([name, value]) => (
					<li key={name}>
						<div className="flex justify-between gap-2 mb-1">
							<span className="truncate" data-tip={name}>
								{name}
							</span>
							<span className="shrink-0 x-tabular font-medium">{format(value)}</span>
						</div>
						<div className="h-1 rounded-xs bg-raised-2">
							<div
								className="h-full bg-accent rounded-xs"
								style={{ width: (value / peak) * 100 + '%' }}
							/>
						</div>
					</li>
				))}
			</ol>
		</section>
	);
}

function Channels({ history, data, days, channel, selection }: Report & { channel: number }) {
	const messages = useT();
	const t = messages.stats;
	const rows = history.channels.filter((r) => !channel || r.id === channel);
	const metric = (
		label: string,
		key: Exclude<keyof ChannelDay, 'game' | 'day' | 'hour' | 'id'>,
		format: Formatter = formatNumber,
	) => ({
		label,
		format,
		total: sum(rows, (r) => r[key]),
		values: daily(rows, days, history.today, (r) => r[key], 0),
	});
	const metrics = [
		metric(t.watchTime, 'duration_ms', duration),
		metric(t.recordings, 'streams'),
		metric(t.space, 'bytes', formatBytes),
		metric(t.messages, 'messages'),
		metric(t.ads, 'ads_ms', duration),
		metric(t.gaps, 'gaps'),
		metric(t.failed, 'failed'),
	];
	const ms = sum(rows, (r) => r.duration_ms);
	const done = sum(rows, (r) => r.done);
	const ended = done + sum(rows, (r) => r.failed);
	const decimal = new Intl.NumberFormat(useLocale(), { maximumFractionDigits: 1 });
	const names = new Map(data.streamers.map((s) => [s.id, s.display_name]));
	return (
		<>
			{rows.length ? (
				<>
					<Trends
						selection={selection}
						metrics={metrics}
						today={history.today}
						hint={t.archives}
						empty={t.noArchives}
					/>
					<div className="grid gap-10 sm:grid-cols-2 @min-[68rem]:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] @min-[68rem]:gap-6 @min-[80rem]:gap-10 border-t border-line pt-6">
						<Details
							title={names.get(channel) ?? t.all}
							rows={[
								[t.average, duration(ms / sum(rows, (r) => r.streams))],
								[
									t.bitrate,
									ms ? decimal.format((sum(rows, (r) => r.bytes) * 0.008) / ms) + ' Mbps' : '—',
								],
								[t.perMinute, ms ? decimal.format((sum(rows, (r) => r.messages) * 60000) / ms) : '—'],
								[t.success, ended ? decimal.format((done / ended) * 100) + ' %' : '—'],
							]}
						/>
						<Ranking
							title={t.games}
							measure={t.watchTime}
							rows={rank(
								rows,
								(r) => r.game || t.unknown,
								(r) => r.duration_ms,
							)}
						/>
						{!channel ? (
							<Ranking
								title={t.perStreamer}
								measure={t.watchTime}
								rows={rank(
									rows,
									(r) => names.get(r.id) ?? String(r.id),
									(r) => r.duration_ms,
								)}
							/>
						) : null}
						<Ranking
							title={t.hour}
							rows={rank(
								rows,
								(r) => String(r.hour).padStart(2, '0') + ':00',
								(r) => r.streams,
							)}
							format={formatNumber}
						/>
					</div>
				</>
			) : (
				<EmptyState icon={ChartColumn} title={t.noArchives} hint={messages.states.widen} />
			)}
			<Archives data={data} channel={channel} />
		</>
	);
}

function Viewing({ history: h, data, days }: Omit<Report, 'selection'>) {
	const t = useT().stats;
	const locale = useLocale();
	const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
	const rows = h.viewing;
	const names = new Map(data.streamers.map((s) => [s.id, s.display_name]));
	const ms = sum(rows, (r) => r.ms);
	const active = new Set(rows.map((r) => r.day)).size;
	const values = daily(rows, days, h.today, (r) => r.ms, Infinity);
	for (const sample of h.server) {
		const i = sample.day - h.today + days - 1;
		values[i] ??= 0;
	}
	return (
		<>
			<div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_18rem]">
				<section className="flex flex-col gap-3">
					<MetricHeading label={t.viewingTime} value={duration(ms)} />
					{ms ? (
						<DailyChart
							values={values}
							today={h.today}
							label={t.viewingTime}
							format={duration}
							empty={t.noViewing}
						/>
					) : (
						<EmptyState icon={ChartColumn} title={t.noViewing} />
					)}
					<p className="reading-note text-fg-muted text-sm">
						{t.viewingHint} {t.categoriesHint}
					</p>
				</section>
				<Details
					title={t.viewer}
					rows={[
						[t.activeDays, formatNumber(active)],
						[t.perDay, active ? duration(ms / active) : '—'],
						[t.opened, formatNumber(h.library.opened)],
						[t.finished, formatNumber(h.library.finished)],
					]}
				/>
			</div>
			{ms ? (
				<div className="grid gap-10 sm:grid-cols-2 @min-[68rem]:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] @min-[68rem]:gap-6 @min-[80rem]:gap-10 border-t border-line pt-6">
					<Ranking
						title={t.byChannel}
						rows={rank(
							rows,
							(r) => names.get(r.id) ?? String(r.id),
							(r) => r.ms,
						)}
					/>
					<Ranking
						title={t.games}
						rows={rank(
							rows,
							(r) => r.game || t.unknown,
							(r) => r.ms,
						)}
					/>
					<Ranking
						title={t.byWeekday + ' (UTC)'}
						rows={rank(
							rows,
							(r) => weekday.format(r.day * DAY),
							(r) => r.ms,
						)}
					/>
				</div>
			) : null}
		</>
	);
}

function Server({ history: h, days, data, selection }: Report) {
	const tr = useT();
	const t = tr.stats;
	const latest = h.server.at(-1);
	const metric = (
		label: string,
		key: 'free' | 'memory' | 'recordings' | 'viewers' | 'received' | 'served',
		format: Formatter = formatBytes,
	) => {
		const values = daily(h.server, days, h.today, (r) => r[key], Infinity);
		const total = !latest
			? null
			: key === 'free'
				? latest.free
				: key === 'received' || key === 'served'
					? sum(h.server, (r) => r[key])
					: Math.max(...h.server.map((r) => r[key]));
		return { label, format, values, total };
	};
	const incidents = Object.entries(h.incidents).map(([day, count]) => ({ day: Number(day), count }));
	const metrics = [
		metric(t.served, 'served'),
		metric(t.received, 'received'),
		metric(t.freeDisk, 'free'),
		metric(t.peakMemory, 'memory'),
		metric(t.peakRecordings, 'recordings', formatNumber),
		metric(t.peakViewers, 'viewers', formatNumber),
		{
			label: t.incidents,
			format: formatNumber,
			total: sum(incidents, (r) => r.count),
			values: daily(incidents, days, h.today, (r) => r.count, 0),
		},
	];
	const rate = (key: 'serve_rate' | 'receive_rate') =>
		latest?.[key] == null ? '—' : formatBytes(latest[key]) + '/s';
	return (
		<>
			<Trends
				selection={selection}
				metrics={metrics}
				today={h.today}
				hint={t.serverHint + ' ' + t.viewersHint}
				empty={t.noData}
			/>
			<div className="grid gap-10 sm:grid-cols-2 border-t border-line pt-6">
				<Details
					title={t.now}
					rows={[
						[t.recording, formatNumber(data.recording)],
						[t.incoming, rate('receive_rate')],
						[t.outgoing, rate('serve_rate')],
						[tr.settings.uptime, duration(data.uptime_ms)],
						[tr.settings.version, data.version],
					]}
				/>
				<Storage data={data} />
			</div>
		</>
	);
}
function Storage({ data }: { data: Stats }) {
	const t = useT();
	const { disk, memory } = data;
	// What `docker stats` shows: the container, its recently used disk cache included.
	const container = memory.cgroup === null ? null : Math.max(0, memory.cgroup - (memory.cache_inactive ?? 0));
	const used = disk.total - disk.free;
	const other = Math.max(0, used - data.bytes);
	const share = (value: number) => (disk.total > 0 ? (value / disk.total) * 100 : 0);
	const unmapped = data.folders ? [data.folders.config, data.folders.recordings].filter((f) => f.unmapped) : [];
	const segments = [
		{ label: t.stats.usedByVixion, value: data.bytes, className: 'bg-accent' },
		{ label: t.stats.otherFiles, value: other, className: 'bg-control-border' },
	];

	return (
		<div className="min-w-0 flex flex-col gap-4">
			<section className="bg-raised ring-line flex flex-col gap-6 rounded-md p-4 sm:p-6 ring-1">
				<div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
					<MetricHeading label={t.stats.space} value={formatBytes(data.bytes)} />
					{disk.total > 0 ? (
						<span className="text-sm text-fg-faint x-tabular pb-1">
							{t.stats.diskFree(formatBytes(disk.free), formatBytes(disk.total))}
						</span>
					) : null}
				</div>
				{disk.total > 0 ? (
					<div className="flex flex-col gap-4">
						<div
							className="bg-raised-2 flex h-2.5 gap-0.5 overflow-hidden rounded-xs"
							role="img"
							aria-label={t.stats.storage}
						>
							{segments.map((segment) =>
								segment.value > 0 ? (
									<div
										key={segment.label}
										data-tip={`${segment.label} ${formatBytes(segment.value)}`}
										className={`${segment.className} h-full min-w-1`}
										style={{ width: `${share(segment.value)}%` }}
									/>
								) : null,
							)}
						</div>
						<ul className="text-sm text-fg-muted flex flex-wrap gap-x-6 gap-y-2">
							{segments.map((segment) => (
								<li key={segment.label} className="flex items-center gap-2">
									<span className={`${segment.className} size-2.5 rounded-xs`} />
									{segment.label}
									<span className="text-fg-faint x-tabular">{formatBytes(segment.value)}</span>
								</li>
							))}
							<li className="flex items-center gap-2">
								<span className="bg-raised-2 ring-line-strong size-2.5 rounded-xs ring-1" />
								{t.stats.free}
								<span className="text-fg-faint x-tabular">{formatBytes(disk.free)}</span>
							</li>
						</ul>
					</div>
				) : null}
			</section>
			<p className="text-sm text-fg-muted">
				{t.stats.memory} · {formatBytes(memory.process)}{' '}
				{container === null
					? null
					: t.stats.memoryContainer(formatBytes(container), formatBytes(memory.cache_active ?? 0))}
			</p>
			{/* Only when it matters: a folder outside any volume is lost with the container. */}
			{unmapped.length > 0 ? (
				<p className="bg-warn-soft text-warning text-sm flex items-start gap-3 rounded-md px-6 py-4">
					<TriangleAlert size={18} className="mt-0.5 flex-none" />
					<span>
						{unmapped.map((folder) => (
							<code key={folder.path} className="font-mono">
								{folder.path}{' '}
							</code>
						))}
						{t.stats.unmapped}
					</span>
				</p>
			) : null}
		</div>
	);
}
function Archives({ data, channel }: { data: Stats; channel: number }) {
	const t = useT();
	const streamers = data.streamers.filter((s) => !channel || s.id === channel);
	const biggest = Math.max(1, ...streamers.map((s) => s.bytes));
	return streamers.length ? (
		<ListSection
			title={t.stats.allTime}
			count={formatNumber(sum(streamers, (s) => s.streams))}
			actions={
				<span className="text-sm text-fg-muted x-tabular">
					{duration(sum(streamers, (s) => s.duration_ms))} · {formatBytes(sum(streamers, (s) => s.bytes))}
				</span>
			}
		>
			<ul className="divide-line divide-y">
				{streamers.map((streamer) => (
					<li key={streamer.id}>
						<Link
							to="/$login"
							params={{ login: streamer.login }}
							className="hover:bg-raised flex min-h-18 items-center gap-3 px-3 sm:px-6 py-4"
						>
							<Avatar src={streamer.avatar_url} name={streamer.display_name} size={36} />
							<span className="flex min-w-0 flex-1 flex-col gap-1">
								<span className="text-sm truncate font-medium">{streamer.display_name}</span>
								<span className="text-sm text-fg-faint x-tabular flex flex-wrap gap-x-3">
									<span className="whitespace-nowrap">{t.streamers.streams(streamer.streams)}</span>
									<span className="whitespace-nowrap">{duration(streamer.duration_ms)}</span>
								</span>
							</span>
							{/* The size, and a bar against the biggest streamer. */}
							<span className="flex w-20 flex-none flex-col items-end gap-2 sm:w-48">
								<span className="text-sm x-tabular font-medium">{formatBytes(streamer.bytes)}</span>
								<span className="bg-raised-2 h-1.5 w-full overflow-hidden rounded-xs">
									<span
										className="bg-accent block h-full rounded-xs"
										style={{ width: `${(streamer.bytes / biggest) * 100}%` }}
									/>
								</span>
							</span>
						</Link>
					</li>
				))}
			</ul>
		</ListSection>
	) : null;
}
