import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import {
	Button,
	NumberField,
	Select,
	SettingRow,
	Settings as SettingsList,
	Switch,
	useConfirm,
} from 'xantoom-design/react';
import { useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { type Folder, type Settings, type SettingsResponse, type StoragePreview, api } from '@/lib/api';
import { formatBytes, formatNumber } from '@/lib/format';
import { statsQuery } from '@/lib/queries';
import { useCan, useMe } from '@/lib/session';
import { GIB, needsReview, storageImpact, storageQuery } from '@/lib/storagePolicy';
import { useAlertCount } from '@/ui/alertCount';
import { DiskMeter } from '@/ui/Disk';
import { PlaybackCheck } from '@/ui/PlaybackCheck';
import { RetentionMenu } from '@/ui/Retention';
import { PageLoading } from '@/ui/Spinner';
import { LoadFailure } from '@/ui/States';
import { toast } from '@/ui/Toasts';
import { MoreSettings } from './Admin';
import { NotFound } from './NotFound';

type View = 'main' | 'server' | 'alerts';
/** Applied as soon as they are changed: none can lose anything. The others wait for a yes. */
const AT_ONCE: ReadonlySet<string> = new Set<keyof Settings>([
	'recording_paused',
	'max_recordings',
	'max_height',
	'h264_only',
	'record_chat',
]);
type Controls = { draft: Settings; set: (patch: Partial<Settings>) => void };
const WEBHOOK_KINDS: { value: Settings['webhook_kind']; label: string }[] = [
	{ value: 'discord', label: 'Discord' },
	{ value: 'ntfy', label: 'ntfy' },
	{ value: 'generic', label: 'JSON' },
];

/** The settings one comes for, then the way to the other pages. Without the right to change them, only the way. */
export function SettingsPage() {
	const can = useCan('settings.manage');
	const alerts = useAlertCount();
	return (
		<div className="settings-column">
			{can ? <Loaded view="main" /> : null}
			<MoreSettings alerts={alerts} />
		</div>
	);
}

export function AlertsPage() {
	return <Loaded view="alerts" />;
}

export function ServerPage() {
	return <Loaded view="server" />;
}

function Loaded({ view }: { view: View }) {
	const can = useCan('settings.manage');
	const me = useMe();
	const query = useQuery({
		queryKey: ['settings', me.id],
		queryFn: async () => api.get<SettingsResponse>('/settings'),
		enabled: can,
		refetchInterval: 30000,
	});
	if (!can) return <NotFound forbidden />;
	if (query.isPending) return <PageLoading />;
	return (
		<>
			{query.error ? (
				<LoadFailure error={query.error} busy={query.isFetching} retry={() => void query.refetch()} />
			) : null}
			{query.data ? <Editor data={query.data} view={view} key={me.id} /> : null}
		</>
	);
}

function Editor({ data, view }: { data: SettingsResponse; view: View }) {
	const me = useMe();
	const t = useT();
	const s = t.settings;
	const client = useQueryClient();
	const [edits, setEdits] = useState<Partial<Settings>>({});
	const [dialog, ask] = useConfirm();
	const { busy: saving, run } = useAction('toast');
	const [applied, setApplied] = useState(false);
	const [reviewing, setReviewing] = useState(false);
	const busy = reviewing || saving;
	useEffect(() => {
		if (!applied) return;
		const timer = setTimeout(() => {
			setApplied(false);
		}, 2500);
		return () => {
			clearTimeout(timer);
		};
	}, [applied]);
	const saved = data.settings;
	const draft = { ...saved, ...edits };
	const dirty = Object.keys(edits).length > 0;
	const discard = async () =>
		!dirty ||
		(await ask({
			title: s.discard,
			confirm: s.leave,
			cancel: t.common.keepEditing,
			icon: <TriangleAlert />,
			tone: 'danger',
		}));
	useBlocker({ disabled: !dirty, enableBeforeUnload: dirty, shouldBlockFn: async () => !(await discard()) });
	const save = async (patch: Partial<Settings>) => {
		await run(async () => {
			await client.cancelQueries({ queryKey: ['settings', me.id] });
			const settings = await api.patch<Settings>('/settings', patch);
			client.setQueryData<SettingsResponse>(['settings', me.id], (old) => (old ? { ...old, settings } : old));
			setEdits((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !(key in patch))));
			for (const key of [
				'audit',
				'storage-preview',
				...('server_name' in patch ? ['me'] : []),
				...('retention_days' in patch ? ['streamers', 'channel', 'library', 'stream'] : []),
			])
				void client.invalidateQueries({ queryKey: [key] });
			setApplied(true);
		});
	};
	const set = (patch: Partial<Settings>) => {
		setApplied(false);
		if (Object.keys(patch).every((key) => AT_ONCE.has(key))) {
			void save(patch);
			return;
		}
		setEdits((current) => {
			const next = { ...current, ...patch };
			for (const key of Object.keys(next) as (keyof Settings)[]) if (next[key] === saved[key]) delete next[key];
			return next;
		});
	};
	const path = storageQuery(draft);
	const [settled, setSettled] = useState(path);
	useEffect(() => {
		if (path === settled) return;
		const timer = setTimeout(() => {
			setSettled(path);
		}, 250);
		return () => {
			clearTimeout(timer);
		};
	}, [path, settled]);
	const preview = useQuery({
		queryKey: ['storage-preview', me.id, settled],
		queryFn: async () => api.get<StoragePreview>(settled),
		enabled: view === 'main',
		refetchInterval: 30000,
		gcTime: 0,
		placeholderData: keepPreviousData,
	});
	const storage = view === 'main';
	const pending = settled !== path || preview.isPlaceholderData;
	const estimate = pending ? undefined : preview.data;
	const excessive =
		!!estimate?.disk &&
		draft.disk_reserve_gb * GIB >= estimate.disk.total &&
		(draft.disk_reserve_gb !== saved.disk_reserve_gb || (!saved.trim_on_low_space && draft.trim_on_low_space));
	const apply = async () => {
		if (!dirty || busy || (storage && (!estimate || excessive || !!preview.error))) return;
		if (storage && needsReview(saved, draft)) {
			setReviewing(true);
			try {
				const latest = await preview.refetch();
				if (!latest.data || latest.error) {
					toast.error(latest.error ?? s.noDisk);
					return;
				}
				const impact = storageImpact(latest.data);
				if (
					!(await ask({
						title: s.confirm,
						icon: <TriangleAlert />,
						description: (
							<>
								<span>{s.irreversible}</span>
								<span className="block font-medium mt-2">
									{t.streamers.streams(impact.count)} · {formatBytes(impact.bytes)}
								</span>
							</>
						),
						tone: 'danger',
						confirm: t.common.save,
						cancel: t.common.cancel,
					}))
				)
					return;
			} finally {
				setReviewing(false);
			}
		}
		await save(edits);
	};
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				void apply();
			}}
			className="flex flex-col gap-6"
		>
			<fieldset disabled={busy} className="grid grid-cols-[minmax(0,1fr)] gap-10 min-w-0">
				{view === 'server' ? (
					<Server draft={draft} set={set} server={data.server} />
				) : view === 'alerts' ? (
					<Notifications draft={draft} set={set} />
				) : (
					<>
						<Space preview={preview.data} folder={data.server.recordings.path} />
						<Recording draft={draft} set={set} />
						<Storage
							draft={draft}
							set={set}
							preview={preview.data}
							pending={pending}
							excessive={excessive}
						/>
						{preview.error ? (
							<p role="alert" className="text-danger">
								{preview.error.message}{' '}
								<Button onClick={() => void preview.refetch()}>{t.common.retry}</Button>
							</p>
						) : null}
					</>
				)}
			</fieldset>
			{dirty ? (
				<div className="sticky bottom-4 bg-raised ring-1 ring-line rounded-md p-3 flex flex-wrap items-center justify-between gap-2">
					<span className="text-fg-muted text-sm">{t.common.unsaved}</span>
					<div className="flex gap-2 ms-auto">
						<Button
							variant="ghost"
							disabled={busy}
							onClick={() => {
								setEdits({});
							}}
						>
							{t.common.cancel}
						</Button>
						<Button
							type="submit"
							variant="primary"
							busy={busy}
							disabled={storage && (!estimate || excessive || !!preview.error)}
						>
							{t.common.save}
						</Button>
					</div>
				</div>
			) : applied ? (
				<p
					role="status"
					className="sticky bottom-4 self-end bg-raised ring-1 ring-line rounded-md p-3 text-md pointer-events-none"
				>
					{t.common.saved}
				</p>
			) : null}
			{dialog}
		</form>
	);
}

/** How much room is left, first: it is what runs out. */
function Space({ preview, folder }: { preview: StoragePreview | undefined; folder: string }) {
	const t = useT();
	const s = t.settings;
	const { data: stats } = useQuery({ ...statsQuery, enabled: useCan('stats.view') });
	if (!preview) return <PageLoading />;
	const { disk, bytes } = preview;
	if (!disk) return <p className="text-warning">{s.noDisk}</p>;
	const perHour = stats?.duration_ms ? stats.bytes / (stats.duration_ms / 3_600_000) : 0;
	const hours = perHour > 0 ? Math.floor(disk.free / perHour) : 0;
	return (
		<section className="space">
			<h2>{t.nav.free(formatBytes(disk.free))}</h2>
			<DiskMeter bytes={bytes} disk={disk} />
			<p>
				{hours > 0 ? `${s.roomFor(formatNumber(hours), hours)} ` : null}
				{s.usedIn(formatBytes(bytes))} <code>{folder}</code>.
			</p>
		</section>
	);
}

function Recording({ draft, set }: Controls) {
	const t = useT();
	const s = t.settings;
	const caps = [...new Set([0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 24, 32, 64, 100, draft.max_recordings])].sort(
		(a, b) => a - b,
	);
	return (
		<>
			<SettingsList title={s.recording} level={2}>
				<SettingRow label={s.automatic} description={s.autoHint}>
					{(control) => (
						<Switch
							{...control}
							checked={!draft.recording_paused}
							onChange={(enabled) => {
								set({ recording_paused: !enabled });
							}}
						/>
					)}
				</SettingRow>
				<SettingRow label={s.limit} description={s.limitHint}>
					{(control) => (
						<select
							{...control}
							className="x-select w-auto"
							value={draft.max_recordings}
							onChange={(e) => {
								set({ max_recordings: Number(e.target.value) });
							}}
						>
							{caps.map((n) => (
								<option key={n} value={n}>
									{n ? formatNumber(n) : s.unlimited}
								</option>
							))}
						</select>
					)}
				</SettingRow>
				<SettingRow label={s.quality} description={s.qualityHint}>
					{(control) => (
						<select
							{...control}
							className="x-select w-auto max-w-full"
							value={draft.max_height}
							onChange={(e) => {
								set({ max_height: Number(e.target.value) });
							}}
						>
							{[0, 1440, 1080, 720, 480, 360].map((height) => (
								<option key={height} value={height}>
									{height ? height + 'p' : s.best}
								</option>
							))}
						</select>
					)}
				</SettingRow>
				<SettingRow label={s.h264Only} description={s.h264OnlyHint}>
					{(control) => (
						<Switch
							{...control}
							checked={draft.h264_only}
							onChange={(h264_only) => {
								set({ h264_only });
							}}
						/>
					)}
				</SettingRow>
				<SettingRow label={s.recordChat}>
					{(control) => (
						<Switch
							{...control}
							checked={draft.record_chat}
							onChange={(record_chat) => {
								set({ record_chat });
							}}
						/>
					)}
				</SettingRow>
			</SettingsList>
		</>
	);
}

function Storage({
	draft,
	set,
	preview,
	pending,
	excessive,
}: Controls & { preview: StoragePreview | undefined; pending: boolean; excessive: boolean }) {
	const t = useT();
	const s = t.settings;
	const impact = preview ? storageImpact(preview) : null;
	return (
		<>
			<SettingsList title={s.retention} level={2}>
				<SettingRow label={s.retentionDays} description={s.retentionHint}>
					{(control) => (
						<RetentionMenu
							id={control.id}
							describedBy={control['aria-describedby']}
							label={s.retentionDays}
							value={draft.retention_days}
							framed
							onChange={(days) => {
								set({ retention_days: days ?? 0 });
							}}
						/>
					)}
				</SettingRow>
				<SettingRow label={s.diskWarning} description={s.warningHint}>
					{(control) => (
						<NumberField
							{...control}
							min={0}
							max={100000}
							unit={s.gb}
							value={draft.disk_warning_gb}
							onChange={(disk_warning_gb) => {
								set({ disk_warning_gb });
							}}
						/>
					)}
				</SettingRow>
				<SettingRow label={s.diskReserve} description={s.reserveHint}>
					{(control) => (
						<NumberField
							{...control}
							min={1}
							max={100000}
							unit={s.gb}
							value={draft.disk_reserve_gb}
							onChange={(disk_reserve_gb) => {
								set({ disk_reserve_gb });
							}}
						/>
					)}
				</SettingRow>
				<SettingRow label={s.cleanup} description={s.cleanupHint}>
					{(control) => (
						<Switch
							{...control}
							checked={draft.trim_on_low_space}
							onChange={(trim_on_low_space) => {
								set({ trim_on_low_space });
							}}
						/>
					)}
				</SettingRow>
			</SettingsList>
			<div aria-live="polite" className="flex flex-col gap-2 empty:hidden">
				{excessive ? <p className="text-danger">{s.tooLarge}</p> : null}
				{draft.disk_warning_gb > 0 && draft.disk_warning_gb <= draft.disk_reserve_gb ? (
					<p className="text-warning">{s.warningOrder}</p>
				) : null}
				{impact && !pending && impact.count > 0 ? (
					<p className="text-warning">{s.willDelete(impact.count, formatBytes(impact.bytes))}</p>
				) : null}
				{impact?.blocked && !pending ? <p className="text-warning">{s.shortage}</p> : null}
			</div>
		</>
	);
}

function Notifications({ draft, set }: Controls) {
	const t = useT();
	return (
		<SettingsList title={t.settings.endpoint} level={2}>
			<SettingRow label={t.logs.delivery} description={t.logs.serverWide}>
				{(control) => (
					<Select
						{...control}
						value={draft.webhook_level}
						onChange={(webhook_level) => {
							set({ webhook_level });
						}}
						options={[
							{ value: 'warning', label: t.logs.warnings },
							{ value: 'error', label: t.logs.errors },
							{ value: 'off', label: t.logs.off },
						]}
					/>
				)}
			</SettingRow>
			<SettingRow label={t.settings.webhookKind}>
				{(control) => (
					<Select
						{...control}
						value={draft.webhook_kind}
						onChange={(webhook_kind) => {
							set({ webhook_kind });
						}}
						options={WEBHOOK_KINDS}
						className="w-44"
					/>
				)}
			</SettingRow>
			<SettingRow label={t.settings.webhook} description={t.settings.webhookHint}>
				{(control) => (
					<input
						{...control}
						type="url"
						placeholder={t.settings.webhookPlaceholder}
						value={draft.webhook_url}
						onChange={(event) => {
							set({ webhook_url: event.target.value });
						}}
						className="x-input w-[26rem] max-w-full"
					/>
				)}
			</SettingRow>
			{(
				[
					['notify_start', t.settings.notifyStart, undefined],
					['notify_end', t.settings.notifyEnd, t.settings.notifyEndHint],
					['notify_expiring', t.settings.notifyExpiring, t.settings.notifyExpiringHint],
				] as const
			).map(([key, label, hint]) => (
				<SettingRow key={key} label={label} description={hint}>
					{(control) => (
						<Switch
							{...control}
							checked={draft[key]}
							disabled={draft.webhook_level === 'off'}
							onChange={(on) => {
								set({ [key]: on });
							}}
						/>
					)}
				</SettingRow>
			))}
		</SettingsList>
	);
}

function Server({ draft, set, server }: Controls & { server: SettingsResponse['server'] }) {
	const t = useT();
	const s = t.settings;
	const state = (value: boolean) => (value ? t.common.on : t.common.off);
	const days = [...new Set([1, 7, 14, 30, 60, 90, draft.session_days])].sort((a, b) => a - b);
	const network: [string, ReactNode][] = [
		[s.web, server.http],
		[s.video, server.video],
		[s.port, server.public_port],
		[s.origin, server.origin || server.media_host || s.same],
		[s.tls, server.tls === 'acme' ? "Let's Encrypt" : server.tls === 'files' ? s.files : t.common.off],
		['DDNS', state(server.ddns)],
		['UPnP', state(server.upnp)],
		[s.proxy, state(server.trust_proxy)],
		[s.format, server.log_json ? 'JSON' : s.plain],
	];
	return (
		<>
			<SettingsList title={s.access} level={2}>
				<SettingRow label={s.name} description={s.nameHint}>
					{(control) => (
						<input
							{...control}
							type="text"
							maxLength={48}
							className="x-input max-w-full w-60"
							placeholder="Vixion"
							value={draft.server_name}
							onChange={(event) => {
								set({ server_name: event.target.value });
							}}
						/>
					)}
				</SettingRow>
				<SettingRow label={s.lifetime} description={s.lifetimeHint}>
					{(control) => (
						<select
							className="x-select w-auto"
							{...control}
							value={draft.session_days}
							onChange={(e) => {
								set({ session_days: Number(e.target.value) });
							}}
						>
							{days.map((n) => (
								<option key={n} value={n}>
									{t.common.days(n)}
								</option>
							))}
						</select>
					)}
				</SettingRow>
			</SettingsList>
			<SettingsList title={s.server} level={2}>
				<SettingRow
					label={t.settings.token}
					description={
						draft.twitch_token_source === 'stored' ? t.settings.tokenStoredHint : t.settings.tokenHint
					}
				>
					{() => (
						<span className="x-badge" data-tone={draft.twitch_token_source ? 'success' : 'warning'}>
							{draft.twitch_token_source ? <CircleCheck aria-hidden /> : <TriangleAlert aria-hidden />}
							{draft.twitch_token_source ? t.settings.tokenSet : s.missing}
						</span>
					)}
				</SettingRow>
				<SettingRow label={s.updates} description={s.updatesHint}>
					{(control) => (
						<Switch
							{...control}
							checked={draft.check_updates}
							onChange={(check_updates) => {
								set({ check_updates });
							}}
						/>
					)}
				</SettingRow>
			</SettingsList>
			<PlaybackCheck origin={server.playback} />

			<SettingsList title={s.paths} level={2}>
				<SettingRow label={s.configFolder}>{() => <FolderFact folder={server.config} />}</SettingRow>
				<SettingRow label={s.recordingsFolder}>{() => <FolderFact folder={server.recordings} />}</SettingRow>
			</SettingsList>
			<details className="x-accordion">
				<summary>{s.network}</summary>
				<div>
					<p className="text-fg-muted text-sm">{s.startup}</p>
					<dl className="divide-line divide-y text-md">
						{network.map(([label, value]) => (
							<div key={label} className="flex justify-between gap-2 flex-wrap py-3">
								<dt>{label}</dt>
								<dd className="text-fg-muted [overflow-wrap:anywhere] x-tabular">{value}</dd>
							</div>
						))}
					</dl>
				</div>
			</details>
		</>
	);
}
/** A folder as Vixion sees it, and where it comes from on the host. */
function FolderFact({ folder }: { folder: Folder }) {
	const t = useT();
	return (
		<span className="min-w-0 max-w-full flex flex-col gap-1 sm:max-w-72 sm:items-end sm:text-end [overflow-wrap:anywhere]">
			<code className="font-mono">{folder.path}</code>
			{folder.source ? (
				<span className="text-sm text-fg-faint">
					<code className="font-mono">{folder.source}</code> {t.settings.onHost}
				</span>
			) : null}
			{folder.unmapped ? (
				<span className="text-sm text-warning flex items-center gap-1.5">
					<TriangleAlert size={14} className="flex-none" />
					{t.stats.unmapped}
				</span>
			) : null}
		</span>
	);
}
