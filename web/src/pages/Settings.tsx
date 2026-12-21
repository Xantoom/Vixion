import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import {
	Button,
	NumberField,
	Options,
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
import { useCan, useMe } from '@/lib/session';
import { GIB, needsReview, storageImpact, storageQuery } from '@/lib/storagePolicy';
import { PlaybackCheck } from '@/ui/PlaybackCheck';
import { RetentionMenu } from '@/ui/Retention';
import { PageLoading } from '@/ui/Spinner';
import { LoadFailure } from '@/ui/States';
import { toast } from '@/ui/Toasts';
import { NotFound } from './NotFound';

type View = 'recording' | 'storage' | 'server' | 'alerts';
type Controls = { draft: Settings; set: (patch: Partial<Settings>) => void };
const WEBHOOK_KINDS: { value: Settings['webhook_kind']; label: string }[] = [
	{ value: 'discord', label: 'Discord' },
	{ value: 'ntfy', label: 'ntfy' },
	{ value: 'generic', label: 'JSON' },
];

export function SettingsPage() {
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
	if (!query.data)
		return <LoadFailure error={query.error} busy={query.isFetching} retry={() => void query.refetch()} />;
	return (
		<>
			{query.error ? (
				<LoadFailure error={query.error} busy={query.isFetching} retry={() => void query.refetch()} />
			) : null}
			<Editor data={query.data} key={me.id} />
		</>
	);
}

function Editor({ data }: { data: SettingsResponse }) {
	const me = useMe();
	const t = useT();
	const s = t.settings;
	const client = useQueryClient();
	const [view, setView] = useState<View>('recording');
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
	const changeView = async (next: View) => {
		if (next !== view && !busy && (await discard())) {
			setEdits({});
			setApplied(false);
			setView(next);
		}
	};
	const save = async (patch: Partial<Settings>) => {
		await run(async () => {
			await client.cancelQueries({ queryKey: ['settings', me.id] });
			const settings = await api.patch<Settings>('/settings', patch);
			client.setQueryData<SettingsResponse>(['settings', me.id], (old) => (old ? { ...old, settings } : old));
			setEdits({});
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
		if (view === 'recording') {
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
		enabled: view === 'storage',
		refetchInterval: 30000,
		gcTime: 0,
		placeholderData: keepPreviousData,
	});
	const storage = view === 'storage';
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
	const tabs: { value: View; label: string }[] = [
		{ value: 'recording', label: s.recording },
		{ value: 'storage', label: t.stats.storage },
		{ value: 'server', label: s.server },
		{ value: 'alerts', label: s.alerts },
	];
	return (
		<div className={`max-w-[44rem] flex flex-col gap-6 ${view === 'alerts' ? '' : '@min-[68rem]:max-w-[91rem]'}`}>
			{dialog}
			<div className="max-sm:hidden">
				<Options
					name="settings"
					legend={s.title}
					value={view}
					onChange={(v) => void changeView(v)}
					options={tabs}
				/>
			</div>
			<select
				aria-label={s.title}
				className="x-select sm:hidden"
				value={view}
				onChange={(e) => void changeView(e.target.value as View)}
			>
				{tabs.map((tab) => (
					<option key={tab.value} value={tab.value}>
						{tab.label}
					</option>
				))}
			</select>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					void apply();
				}}
				className="flex flex-col gap-6"
			>
				<fieldset disabled={busy} className="settings-fields grid grid-cols-[minmax(0,1fr)] gap-10 min-w-0">
					{view === 'recording' ? (
						<Recording draft={draft} set={set} active={data.server.recording} />
					) : view === 'server' ? (
						<Server draft={draft} set={set} server={data.server} />
					) : view === 'alerts' ? (
						<Notifications draft={draft} set={set} />
					) : (
						<>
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
						className="sticky bottom-4 self-end bg-raised ring-1 ring-line rounded-md p-3 text-sm pointer-events-none"
					>
						{t.common.saved}
					</p>
				) : null}
			</form>
		</div>
	);
}

function Recording({ draft, set, active }: Controls & { active: number }) {
	const t = useT();
	const s = t.settings;
	const caps = [...new Set([0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 24, 32, 64, 100, draft.max_recordings])].sort(
		(a, b) => a - b,
	);
	return (
		<>
			<SettingsList title={s.captures} level={2}>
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
				<SettingRow label={t.stats.recording}>
					{() => (
						<span className="x-tabular">
							{formatNumber(active)}
							{draft.max_recordings ? ' / ' + draft.max_recordings : ''}
						</span>
					)}
				</SettingRow>
			</SettingsList>
			<SettingsList title={s.picture} level={2}>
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
			<p className="col-span-full text-sm text-fg-muted -mt-4">{s.next}</p>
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
	const disk = preview?.disk;
	const impact = preview ? storageImpact(preview) : null;
	return (
		<>
			<section className="flex flex-col gap-3">
				<h2 className="text-md">{s.disk}</h2>
				{disk && preview ? (
					<>
						<div className="flex gap-2 flex-wrap justify-between items-end">
							<p className="metric-value">{formatBytes(preview.bytes)}</p>
							<span className="text-fg-muted text-sm">
								{t.stats.diskFree(formatBytes(disk.free), formatBytes(disk.total))}
							</span>
						</div>
						<div className="flex h-3 bg-raised-2 overflow-hidden rounded-xs" aria-hidden>
							<div className="bg-accent" style={{ width: (100 * preview.bytes) / disk.total + '%' }} />
							<div
								className="bg-control-border"
								style={{
									width:
										(100 * Math.max(0, disk.total - disk.free - preview.bytes)) / disk.total + '%',
								}}
							/>
						</div>
						<div className="flex justify-between gap-2 flex-wrap text-sm text-fg-muted">
							<span>{t.stats.usedByVixion}</span>
							<span>
								{s.protected} · {formatBytes(preview.protected)}
							</span>
						</div>
					</>
				) : (
					<p className="text-sm text-fg-muted">{preview ? s.noDisk : t.common.loading}</p>
				)}
			</section>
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
				<SettingRow label={s.days} description={s.daysHint}>
					{(control) => (
						<NumberField
							{...control}
							min={0}
							max={3650}
							value={draft.retention_days}
							onChange={(retention_days) => {
								set({ retention_days });
							}}
						/>
					)}
				</SettingRow>
				<SettingRow label={s.override}>
					{() => <span className="x-tabular">{preview?.overrides ?? '—'}</span>}
				</SettingRow>
			</SettingsList>
			<SettingsList title={s.storagePolicy} level={2}>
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
			<section className="flex flex-col gap-3" aria-live="polite">
				<h2 className="text-md">{s.preview}</h2>
				{excessive ? <p className="text-danger text-sm">{s.tooLarge}</p> : null}
				{draft.disk_warning_gb > 0 && draft.disk_warning_gb <= draft.disk_reserve_gb ? (
					<p className="text-warning text-sm">{s.warningOrder}</p>
				) : null}
				{preview && impact && !pending ? (
					<>
						<dl className="flex flex-col gap-2 text-sm x-tabular">
							{(
								[
									[s.expire, preview.expired, preview.expired_bytes],
									[s.reclaim, preview.trim, preview.trim_bytes],
								] as const
							).map(([label, count, size]) => (
								<div key={label} className="flex flex-wrap gap-1 justify-between">
									<dt>{label}</dt>
									<dd className="font-medium">
										{t.streamers.streams(count)} · {formatBytes(size)}
									</dd>
								</div>
							))}
						</dl>
						{impact.blocked ? <p className="text-warning text-sm">{s.shortage}</p> : null}
					</>
				) : (
					<span>{t.common.loading}</span>
				)}
				<p className="text-fg-muted text-sm">{s.previewHint}</p>
			</section>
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

			<section className="flex flex-col gap-3">
				<h2 className="text-md">{s.network}</h2>
				<p className="text-fg-muted text-sm">{s.startup}</p>
				<dl className="divide-line divide-y text-sm">
					{network.map(([label, value]) => (
						<div key={label} className="flex justify-between gap-2 flex-wrap py-3">
							<dt>{label}</dt>
							<dd className="text-fg-muted [overflow-wrap:anywhere] x-tabular">{value}</dd>
						</div>
					))}
				</dl>
			</section>
			<SettingsList title={s.paths} level={2}>
				<SettingRow label={s.configFolder}>{() => <FolderFact folder={server.config} />}</SettingRow>
				<SettingRow label={s.recordingsFolder}>{() => <FolderFact folder={server.recordings} />}</SettingRow>
			</SettingsList>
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
