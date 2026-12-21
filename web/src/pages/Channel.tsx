import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { BadgeCheck, CircleDot, CircleStop, ExternalLink, Eye, Film, Plus, Settings2, Trash2 } from 'lucide-react';
import { type FormEvent, memo, useId, useState } from 'react';
import {
	SearchField,
	Button,
	NumberField,
	Select,
	SettingRow,
	Switch,
	type Tab as DsTab,
	Tabs,
	useConfirm,
} from 'xantoom-design/react';
import { useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { type ChannelPage as Page, type ChannelRules, type Streamer, type TwitchVideo, api } from '@/lib/api';
import {
	formatBytes,
	formatClock,
	formatDateFull,
	formatDuration,
	formatNumber,
	formatRelative,
	formatShort,
} from '@/lib/format';
import { forgetProgress, resumeAt } from '@/lib/progress';
import { channelQuery, streamersQuery } from '@/lib/queries';
import { useCan, useRouteParams } from '@/lib/session';
import { Avatar } from '@/ui/Avatar';
import { FormDialog } from '@/ui/FormDialog';
import { CaptureMark, captureState } from '@/ui/MediaStatus';
import { usePageTitle } from '@/ui/pageNavigation';
import { RecordingTile } from '@/ui/RecordingTile';
import { RetentionMenu } from '@/ui/Retention';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, NoMatches } from '@/ui/States';
import { StreamTile, type TileChannel, TileMark } from '@/ui/StreamTile';
import { toast } from '@/ui/Toasts';
import { WordList } from '@/ui/WordList';
import { ChannelChats } from './ChannelChats';
import { ResourceError } from './NotFound';

/** Tiles past the first rows are laid out and painted only near the screen. */
const OFFSCREEN_FROM = 12;
/** Fewer than this are seen at a glance: nothing to search or filter. */
const WORTH_FILTERING = 9;

export function ChannelPage() {
	const { login } = useRouteParams();
	return <Channel key={login} login={login} />;
}

function Channel({ login }: { login: string }) {
	const [search, setSearch] = useState('');
	const [resume, setResume] = useState(false);
	const [kept, setKept] = useState(false);
	const t = useT();
	const { data, dataUpdatedAt, isPending, error, refetch, isFetching } = useQuery(channelQuery(login));
	const name = data?.streamer?.display_name ?? data?.profile?.display_name ?? login;
	usePageTitle(name, !isPending);
	const [tab, setTab] = useState<'recordings' | 'chats' | 'twitch' | null>(null);
	const canManage = useCan('streamers.manage');

	if (isPending) return <PageLoading layout="screen" label={t.states.channel} />;
	if (error) return <ResourceError resource="channel" error={error} retry={() => void refetch()} busy={isFetching} />;
	const { profile, streamer, streams } = data;

	// The Twitch tab chosen earlier is gone while Twitch can't be reached.
	const chosen = tab === 'twitch' && !profile ? null : tab;
	const shown = chosen ?? (streamer || !profile?.videos.length ? 'recordings' : 'twitch');

	const query = search.trim().toLowerCase();
	const filtered = streams.filter(
		(stream) =>
			(!kept || stream.keep_forever) &&
			(!resume || (stream.status !== 'recording' && resumeAt(stream) > 0)) &&
			(!query ||
				(stream.title || t.stream.untitled).toLowerCase().includes(query) ||
				stream.game?.toLowerCase().includes(query)),
	);

	const live = profile?.live ?? null;
	// The recording in progress is the broadcast on air: one tile says both.
	const finished = filtered.filter((stream) => stream.status !== 'recording');
	const filtering = Boolean(query || kept || resume);
	const onAir = !filtering && (live !== null || streamer?.live != null || streamer?.recording != null);
	const count = finished.length + (onAir ? 1 : 0);
	// A single picture has its words at its side, where nothing else would be.
	const alone = !filtering && count === 1 ? 'beside' : 'under';

	const recordingsPanel = (
		<div className="x-stack" data-gap="6">
			{streams.length >= WORTH_FILTERING ? (
				<div className="x-cluster">
					<SearchField
						className="min-w-0 flex-[1_1_16rem] max-w-md"
						clearLabel={t.common.clearSearch}
						label={t.channel.find}
						placeholder={t.channel.find}
						value={search}
						onChange={setSearch}
					/>
					<Button
						aria-pressed={resume}
						onClick={() => {
							setResume(!resume);
						}}
					>
						{t.channel.resumeFilter}
					</Button>
					<Button
						aria-pressed={kept}
						onClick={() => {
							setKept(!kept);
						}}
					>
						{t.channel.keptFilter}
					</Button>
					<span role="status" className="text-sm text-fg-muted x-tabular">
						{filtering ? t.streamers.streams(filtered.length) : null}
					</span>
				</div>
			) : null}
			{count > 0 ? (
				<ul className="wall" data-few={!filtering && count <= 3 ? count : undefined}>
					{onAir ? (
						<li data-on-air>
							<OnAirTile data={data} name={name} layout={alone} />
						</li>
					) : null}
					{finished.map((stream, index) => (
						<li
							key={stream.id}
							style={{ '--x-lazy-size': '18rem' } as React.CSSProperties}
							className={index >= OFFSCREEN_FROM ? 'x-lazy' : undefined}
						>
							<RecordingTile
								own
								menu
								layout={alone}
								now={stream.expires_at ? dataUpdatedAt : 0}
								item={stream}
								channel={{ login, name }}
							/>
						</li>
					))}
				</ul>
			) : filtering ? (
				<NoMatches
					title={t.channel.noMatches}
					reset={() => {
						setSearch('');
						setResume(false);
						setKept(false);
					}}
				/>
			) : (
				<EmptyState
					icon={Film}
					title={t.streamer.empty}
					hint={streamer?.monitored ? t.states.next : canManage ? t.states.watch : undefined}
				/>
			)}
		</div>
	);

	const twitchPanel =
		profile && profile.videos.length > 0 ? (
			<ul className="wall">
				{profile.videos.map((video, index) => (
					<li
						key={video.id}
						style={{ '--x-lazy-size': '18rem' } as React.CSSProperties}
						className={index >= OFFSCREEN_FROM ? 'x-lazy' : undefined}
					>
						<VideoTile
							video={video}
							channel={{ login, name }}
							// The broadcast on air has no picture yet: the live one stands in.
							fallback={index === 0 && profile.live ? profile.live.preview_url : null}
						/>
					</li>
				))}
			</ul>
		) : (
			<EmptyState icon={Film} title={t.channel.noVideos} />
		);

	const tabItems: DsTab[] = [
		{ id: 'recordings', label: t.channel.recordings, panel: recordingsPanel },
		...(streamer && streams.some((stream) => stream.chat_messages > 0)
			? [{ id: 'chats', label: t.chat.all, panel: <ChannelChats streamerId={streamer.id} login={login} /> }]
			: []),
		...(profile ? [{ id: 'twitch', label: t.channel.twitchVideos, panel: twitchPanel }] : []),
	];

	return (
		<>
			<Banner src={profile?.banner_url ?? streamer?.banner_url ?? null} />
			<div className="railed mx-auto max-w-[120rem] px-4 pt-4 pb-16 sm:px-6 sm:pt-6">
				<Who data={data} name={name} />
				<div className="min-w-0">
					<Tabs
						label={name}
						tabs={tabItems}
						value={shown}
						onChange={(next) => {
							if (next !== 'recordings' && next !== 'chats' && next !== 'twitch') return;
							setTab(next);
							// Twitch shows the running broadcast's picture only after a while: asked
							// again on each visit until it has one.
							if (
								next === 'twitch' &&
								profile?.live &&
								profile.videos.some((video) => !video.thumbnail_url)
							) {
								void refetch();
							}
						}}
					/>
				</div>
			</div>
		</>
	);
}

function Banner({ src }: { src: string | null }) {
	if (!src) return null;
	return (
		<div className="bg-raised-2 h-24 overflow-hidden sm:h-36 lg:h-44">
			<img
				src={src}
				alt=""
				fetchPriority="high"
				referrerPolicy="no-referrer"
				className="size-full object-cover"
			/>
		</div>
	);
}

/** Who the channel is, whether its broadcasts are recorded, and what can be changed about it. */
function Who({ data, name }: { data: Page; name: string }) {
	const t = useT();
	const { profile, streamer } = data;
	const live = Boolean(profile?.live ?? streamer?.live) || streamer?.recording != null;
	const login = streamer?.login ?? profile?.login ?? '';
	const last = profile?.last_broadcast ?? streamer?.last_stream_at ?? null;
	const state = streamer ? captureState(streamer) : null;
	const facts = [
		profile ? t.channel.followers(formatNumber(profile.followers)) : null,
		streamer && streamer.stream_count > 0
			? `${t.streamers.streams(streamer.stream_count)}, ${formatBytes(streamer.total_bytes)}`
			: null,
		!live && last ? t.channel.lastLive(formatRelative(last)) : null,
	].filter((fact) => fact !== null);

	return (
		<header className="rail who">
			<div className="who-name">
				<Avatar
					src={streamer?.avatar_url ?? profile?.avatar_url ?? null}
					name={name}
					size={96}
					live={live}
					className="max-lg:[--on-air-size:4rem]"
				/>
				<div className="min-w-0">
					<h1 className="section-title">
						{name}
						{profile?.partner ? (
							<BadgeCheck
								size={20}
								className="ms-2 inline-block align-[-0.15em] text-accent"
								aria-label={t.channel.partner}
								data-tip={t.channel.partner}
							/>
						) : null}
					</h1>
					<ul className="mt-1 text-sm text-fg-muted">
						{facts.map((fact) => (
							<li key={fact}>{fact}</li>
						))}
					</ul>
				</div>
			</div>
			{profile ? null : <p className="text-sm text-warning">{t.channel.twitchDown}</p>}
			{streamer ? (
				<div className="x-stack" data-gap="3">
					<RecordSwitch streamer={streamer} />
					<p className={`text-sm ${streamer.recording ? 'text-success' : 'text-fg-muted'}`}>
						{state && live && state !== 'disabled'
							? t.streamers.explain[state]
							: streamer.monitored
								? t.streamer.willRecord
								: t.streamer.wontRecord}
					</p>
					<CaptureButton streamer={streamer} live={live} />
				</div>
			) : (
				<AddButton login={login} name={name} />
			)}
			<div className="who-links">
				{streamer ? <StreamerActions streamer={streamer} /> : null}
				<a className="x-button" href={`https://www.twitch.tv/${login}`} target="_blank" rel="noreferrer">
					<ExternalLink />
					{t.streamer.openTwitch}
				</a>
			</div>
		</header>
	);
}

/** Records the streamer's broadcasts or not, at once. */
function RecordSwitch({ streamer }: { streamer: Streamer }) {
	const t = useT();
	const client = useQueryClient();
	const canManage = useCan('streamers.manage');
	const [dialog, ask] = useConfirm();
	const { run, busy } = useAction('toast');
	/** What was just chosen, until the page says so too. */
	const [chosen, setChosen] = useState<boolean | null>(null);
	if (!canManage) return null;

	const change = async (monitored: boolean) => {
		if (
			!monitored &&
			streamer.recording &&
			!(await ask({
				title: t.streamer.offTitle(streamer.display_name),
				description: t.streamer.offLead,
				icon: <CircleStop />,
				confirm: t.streamer.off,
				cancel: t.common.cancel,
				tone: 'danger',
			}))
		)
			return;
		setChosen(monitored);
		await run(async () => {
			await api.patch(`/streamers/${streamer.id}`, { monitored });
			await Promise.all([
				client.invalidateQueries({ queryKey: ['channel'] }),
				client.invalidateQueries({ queryKey: streamersQuery.queryKey }),
			]);
		});
		setChosen(null);
	};
	return (
		<>
			<Switch
				label={t.streamer.recordLives}
				checked={chosen ?? streamer.monitored}
				disabled={busy}
				onChange={(monitored) => void change(monitored)}
			/>
			{dialog}
		</>
	);
}

/** Cuts the recording in progress, or takes up again one cut by hand while the broadcast lasts. */
function CaptureButton({ streamer, live }: { streamer: Streamer; live: boolean }) {
	const t = useT();
	const client = useQueryClient();
	const canManage = useCan('streamers.manage');
	const [dialog, ask] = useConfirm();
	const { busy, run } = useAction('toast');
	const resumable = live && streamer.monitored && streamer.stopped && !streamer.recording;
	if (!canManage || (!streamer.recording && !resumable)) return null;

	const act = async () => {
		const stop = streamer.recording !== null;
		if (
			stop &&
			!(await ask({
				title: t.streamer.stopTitle,
				description: t.streamer.stopLead,
				confirm: t.streamer.cut,
				cancel: t.common.cancel,
				tone: 'danger',
				icon: <CircleStop />,
			}))
		)
			return;
		await run(async () => {
			await api.post(`/streamers/${streamer.id}/${stop ? 'stop' : 'resume'}`);
			await Promise.all([
				client.invalidateQueries({ queryKey: ['channel'] }),
				client.invalidateQueries({ queryKey: streamersQuery.queryKey }),
			]);
			if (!stop) toast.ok(t.streamer.resumed);
		});
	};
	return (
		<>
			<Button busy={busy} className="self-start" onClick={() => void act()}>
				{streamer.recording ? <CircleStop /> : <CircleDot />}
				{streamer.recording ? t.streamer.stop : t.streamer.resume}
			</Button>
			{dialog}
		</>
	);
}

/** The broadcast on air, first on the wall. It plays on Twitch: here, once it is over. */
function OnAirTile({ data, name, layout }: { data: Page; name: string; layout: 'under' | 'beside' }) {
	const t = useT();
	const { profile, streamer } = data;
	const live = profile?.live ?? streamer?.live ?? null;
	const login = streamer?.login ?? profile?.login ?? '';
	const viewers = live?.viewers ?? null;
	return (
		<StreamTile
			own
			layout={layout}
			eager
			opens={{ href: `https://www.twitch.tv/${login}` }}
			channel={{ login, name }}
			title={live?.title ?? ''}
			game={live?.game ?? null}
			gameArt={live?.game_art_url ?? null}
			note={live?.since ? t.streamers.liveSince(formatRelative(live.since)) : t.channel.watchOnTwitch}
			src={
				live
					? (profile?.live?.preview_url ??
						`https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-1280x720.jpg`)
					: null
			}
			fallback={<Film size={24} />}
			marks={
				<>
					{viewers === null ? null : (
						<TileMark tip={t.channel.viewers(formatNumber(viewers))} detail={t.channel.watchOnTwitch}>
							<Eye aria-hidden />
							<span aria-hidden>{formatShort(viewers)}</span>
							<span className="sr-only">{t.channel.viewers(formatNumber(viewers))}</span>
						</TileMark>
					)}
					{streamer ? <CaptureMark streamer={streamer} /> : null}
				</>
			}
		/>
	);
}

function AddButton({ login, name }: { login: string; name: string }) {
	const t = useT();
	const client = useQueryClient();
	const canManage = useCan('streamers.manage');
	const { busy, run } = useAction('toast');
	if (!canManage) return null;
	const add = async () => {
		await run(async () => {
			await api.post<Streamer>('/streamers', { login });
			await Promise.all([
				client.invalidateQueries({ queryKey: ['channel', login] }),
				client.invalidateQueries({ queryKey: streamersQuery.queryKey }),
			]);
			toast.ok(t.streamers.added(name));
		});
	};
	return (
		<Button variant="primary" busy={busy} data-tip={t.channel.addHint} onClick={() => void add()}>
			<Plus size={18} strokeWidth={2.4} />
			{t.channel.add}
		</Button>
	);
}

function StreamerActions({ streamer }: { streamer: Streamer }) {
	const t = useT();
	const canManage = useCan('streamers.manage');
	const [settings, setSettings] = useState(false);
	if (!canManage) return null;
	return (
		<>
			<Button
				onClick={() => {
					setSettings(true);
				}}
			>
				<Settings2 />
				{t.streamer.settings}
			</Button>
			{settings ? (
				<SettingsDialog
					streamer={streamer}
					onClose={() => {
						setSettings(false);
					}}
				/>
			) : null}
		</>
	);
}

/** A past broadcast still on Twitch: opens there. */
const VideoTile = memo(function VideoTile({
	video,
	channel,
	fallback,
}: {
	video: TwitchVideo;
	channel: TileChannel;
	fallback: string | null;
}) {
	const t = useT();
	const length = video.duration_s * 1000;
	return (
		<StreamTile
			own
			opens={{ href: `https://www.twitch.tv/videos/${video.id}` }}
			channel={channel}
			title={video.title}
			game={video.game}
			gameArt={null}
			note={
				video.created_at ? (
					<span data-tip={formatDateFull(video.created_at)}>{formatRelative(video.created_at)}</span>
				) : null
			}
			src={video.thumbnail_url ?? fallback}
			fallback={<Film size={24} />}
			marks={
				<TileMark
					end
					tip={t.library.length(formatDuration(length))}
					detail={t.channel.views(formatNumber(video.views))}
				>
					{formatClock(video.duration_s)}
				</TileMark>
			}
		/>
	);
});

/** What is recorded, how long streams stay, and deleting the streamer. */
function SettingsDialog({ streamer, onClose }: { streamer: Streamer; onClose: () => void }) {
	const t = useT();
	const client = useQueryClient();
	const navigate = useNavigate();
	// null follows the general setting, 0 keeps them for good.
	const [retention, setRetention] = useState<number | null>(streamer.retention_days);
	const [rules, setRules] = useState(streamer.rules);
	const { busy, run } = useAction('toast');
	const [confirmDialog, ask] = useConfirm();
	const formId = useId();
	const [open, setOpen] = useState(true);
	const fallback = streamer.default_retention_days;
	const edited = retention !== streamer.retention_days || JSON.stringify(rules) !== JSON.stringify(streamer.rules);
	const streams =
		client
			.getQueriesData<Page>({ queryKey: ['channel'] })
			.find(([, data]) => data?.streamer?.id === streamer.id)?.[1]?.streams ?? [];
	const categories = [...new Set(streams.map((stream) => stream.game).filter((game) => game !== null))];
	const picture = (height: number) => (height ? `${height}p` : t.settings.best);
	const change = (next: Partial<ChannelRules>) => {
		setRules((current) => ({ ...current, ...next }));
	};
	const close = () => {
		setOpen(false);
	};

	const save = async (event: FormEvent) => {
		event.preventDefault();
		// Parts after the first belong to the same broadcast.
		const counted = streams.filter((s) => s.part === 1 && !s.keep_forever && s.status !== 'recording').length;
		const over = rules.keep_last && rules.keep_last !== streamer.rules.keep_last ? counted - rules.keep_last : 0;
		if (
			over > 0 &&
			!(await ask({
				title: t.streamer.keepLastTitle,
				description: t.streamer.keepLastLead(over),
				icon: <Trash2 />,
				confirm: t.common.save,
				cancel: t.common.cancel,
				tone: 'danger',
			}))
		)
			return;
		await run(async () => {
			await api.patch(`/streamers/${streamer.id}`, { retention_days: retention, rules });
			await Promise.all([
				client.invalidateQueries({ queryKey: ['channel'] }),
				client.invalidateQueries({ queryKey: streamersQuery.queryKey }),
			]);
			toast.ok(t.common.saved);
			close();
		});
	};

	const removeStreamer = async () => {
		const ok = await ask({
			title: t.streamer.removeTitle(streamer.display_name),
			description:
				streamer.stream_count > 0 ? (
					<>
						<strong className="text-fg">{t.streamer.removeRecordings(streamer.stream_count)}</strong>{' '}
						{t.streamer.removeKeep}
					</>
				) : undefined,
			icon: <Trash2 />,
			confirm: t.common.delete,
			cancel: t.common.cancel,
			tone: 'danger',
		});
		if (!ok) return;
		await run(async () => {
			await api.delete(`/streamers/${streamer.id}?recordings=true`);
			forgetProgress(streams.map((stream) => stream.id));
			await client.invalidateQueries({ queryKey: streamersQuery.queryKey });
			await navigate({ to: '/' });
		});
	};

	return (
		<FormDialog
			open={open}
			onClose={onClose}
			edited={edited}
			icon={<Settings2 />}
			title={t.streamer.settingsTitle(streamer.display_name)}
			formId={formId}
			busy={busy}
			onCancel={close}
			remove={{ label: t.streamer.remove, onClick: () => void removeStreamer() }}
		>
			<form inert={busy} id={formId} className="x-settings" onSubmit={(event) => void save(event)}>
				<ul>
					<SettingRow label={t.streamer.keepRow}>
						{(control) => (
							<RetentionMenu
								id={control.id}
								label={t.streamer.keepRow}
								value={retention}
								fallback={fallback}
								onChange={setRetention}
							/>
						)}
					</SettingRow>
					<SettingRow label={t.streamer.keepLast} description={t.streamer.keepLastHint}>
						{(control) => (
							<NumberField
								{...control}
								min={0}
								max={10000}
								value={rules.keep_last}
								onChange={(keep_last) => {
									change({ keep_last });
								}}
							/>
						)}
					</SettingRow>
				</ul>
				<details
					className="x-accordion"
					open={streamer.rules.only.length + streamer.rules.except.length > 0 || undefined}
				>
					<summary>{t.streamer.rules}</summary>
					<div className="x-stack" data-gap="4">
						<ul>
							<SettingRow label={t.streamer.quality}>
								{(control) => (
									<Select
										id={control.id}
										variant="ghost"
										value={rules.max_height === null ? 'follow' : String(rules.max_height)}
										onChange={(next) => {
											change({ max_height: next === 'follow' ? null : Number(next) });
										}}
										options={[
											{
												value: 'follow',
												label: t.streamer.qualityGeneral(picture(streamer.default_max_height)),
											},
											...[0, 1440, 1080, 720, 480, 360].map((height) => ({
												value: String(height),
												label: picture(height),
											})),
										]}
									/>
								)}
							</SettingRow>
							<SettingRow label={t.streamer.minMinutes}>
								{(control) => (
									<NumberField
										{...control}
										min={0}
										max={1440}
										unit={t.streamer.minutes}
										value={rules.min_minutes}
										onChange={(min_minutes) => {
											change({ min_minutes });
										}}
									/>
								)}
							</SettingRow>
						</ul>
						<p className="text-sm text-fg-muted">{t.streamer.rulesHint}</p>
						<WordList
							label={t.streamer.only}
							placeholder={t.streamer.addCategory}
							words={rules.only}
							suggestions={categories}
							onChange={(only) => {
								change({ only });
							}}
						/>
						<WordList
							label={t.streamer.except}
							placeholder={t.streamer.addCategory}
							words={rules.except}
							suggestions={categories}
							onChange={(except) => {
								change({ except });
							}}
						/>
						<WordList
							label={t.streamer.exceptTitle}
							placeholder={t.streamer.addWord}
							words={rules.except_title}
							onChange={(except_title) => {
								change({ except_title });
							}}
						/>
					</div>
				</details>
			</form>
			{confirmDialog}
		</FormDialog>
	);
}
