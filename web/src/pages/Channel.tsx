import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { BadgeCheck, CircleDot, CircleStop, ExternalLink, Film, Plus, Settings2, Trash2 } from 'lucide-react';
import { type FormEvent, memo, useId, useState } from 'react';
import {
	SearchField,
	Button,
	IconButton,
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
import { formatBytes, formatClock, formatDateFull, formatNumber, formatRelative, formatShort } from '@/lib/format';
import { forgetProgress, resumeAt } from '@/lib/progress';
import { channelQuery, streamersQuery } from '@/lib/queries';
import { useCan, useRouteParams } from '@/lib/session';
import { Avatar } from '@/ui/Avatar';
import { livePicture, RecordedDeck, RecordingDeck } from '@/ui/Deck';
import { FormDialog } from '@/ui/FormDialog';
import { CaptureMark } from '@/ui/MediaStatus';
import { usePageTitle } from '@/ui/pageNavigation';
import { PicMark, type TileChannel } from '@/ui/Picture';
import { RecordingTile } from '@/ui/RecordingTile';
import { RetentionMenu } from '@/ui/Retention';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, NoMatches } from '@/ui/States';
import { StreamTile } from '@/ui/StreamTile';
import { toast } from '@/ui/Toasts';
import { Wall } from '@/ui/Wall';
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
	const finished = filtered.filter((stream) => stream.status !== 'recording');
	const filtering = Boolean(query || kept || resume);
	const channel = { login, name, avatar: streamer?.avatar_url ?? profile?.avatar_url ?? null };
	const onAir = !filtering && (live ?? streamer?.live ?? null) !== null;
	// Large at the top: the recording in progress or else, while nothing is on air, the latest.
	const lead = filtering ? null : streamer?.recording ? 'recording' : onAir ? null : finished[0] ? 'latest' : null;
	const others = lead === 'latest' ? finished.slice(1) : finished;
	const tiles = others.map((stream, index) => (
		<li
			key={stream.id}
			style={{ '--x-lazy-size': '18rem' } as React.CSSProperties}
			className={index >= OFFSCREEN_FROM ? 'x-lazy' : undefined}
		>
			<RecordingTile own now={dataUpdatedAt} item={stream} channel={channel} />
		</li>
	));
	if (onAir && lead === null)
		tiles.unshift(
			<li key="live">
				<OnAirTile data={data} channel={channel} at={dataUpdatedAt} />
			</li>,
		);

	const recordingsPanel = (
		<div className="page-section streamer-panel">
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
			{lead === 'recording' && streamer?.recording ? (
				<RecordingDeck own streamer={{ ...streamer, recording: streamer.recording }} at={dataUpdatedAt} />
			) : lead === 'latest' && finished[0] ? (
				<RecordedDeck own item={finished[0]} channel={channel} now={dataUpdatedAt} />
			) : null}
			{tiles.length > 0 ? (
				<Wall>{tiles}</Wall>
			) : lead ? null : filtering ? (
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
			<Wall>
				{profile.videos.map((video, index) => (
					<li
						key={video.id}
						style={{ '--x-lazy-size': '18rem' } as React.CSSProperties}
						className={index >= OFFSCREEN_FROM ? 'x-lazy' : undefined}
					>
						<VideoTile
							video={video}
							channel={channel}
							// The broadcast on air has no picture yet: the live one stands in.
							fallback={index === 0 && profile.live ? profile.live.preview_url : null}
						/>
					</li>
				))}
			</Wall>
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
			<div className="page-edges streamer-page">
				<Who data={data} name={name} />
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
		</>
	);
}

function Banner({ src }: { src: string | null }) {
	return (
		<div className="banner" data-empty={src ? undefined : ''}>
			{src ? <img src={src} alt="" fetchPriority="high" referrerPolicy="no-referrer" /> : null}
		</div>
	);
}

/** Who the channel is, what the disk holds of it, and whether its broadcasts are recorded. */
function Who({ data, name }: { data: Page; name: string }) {
	const t = useT();
	const { profile, streamer } = data;
	const live = Boolean(profile?.live ?? streamer?.live);
	const login = streamer?.login ?? profile?.login ?? '';
	const last = profile?.last_broadcast ?? streamer?.last_stream_at ?? null;
	return (
		<header className="who">
			<Avatar
				src={profile?.avatar_url ?? streamer?.avatar_url ?? null}
				name={name}
				size={144}
				live={live}
				recording={streamer?.recording != null}
				className="who-face"
			/>
			<div className="who-name">
				<h1>
					{name}
					{profile?.partner ? (
						<BadgeCheck aria-label={t.channel.partner} data-tip={t.channel.partner} />
					) : null}
				</h1>
				<p>
					{!profile ? (
						<span className="text-warning">{t.channel.twitchDown}</span>
					) : streamer ? (
						streamer.stream_count > 0 ? (
							t.streamer.onDisk(streamer.stream_count, formatBytes(streamer.total_bytes))
						) : (
							t.streamer.nothingOnDisk
						)
					) : (
						[
							t.channel.followers(formatNumber(profile.followers)),
							!live && last ? t.channel.lastLive(formatRelative(last)) : null,
						]
							.filter(Boolean)
							.join(', ')
					)}
				</p>
			</div>
			<div className="who-set">
				{streamer ? <RecordSwitch streamer={streamer} /> : <AddButton login={login} name={name} />}
				<div className="flex items-center gap-1">
					{streamer ? <CaptureButton streamer={streamer} live={live} /> : null}
					<a
						className="x-button"
						data-variant="ghost"
						data-icon=""
						href={`https://www.twitch.tv/${login}`}
						target="_blank"
						rel="noreferrer"
						aria-label={t.streamer.openTwitch}
						data-tip={t.streamer.openTwitch}
					>
						<ExternalLink />
					</a>
					{streamer ? <StreamerSettings streamer={streamer} /> : null}
				</div>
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
			<IconButton
				label={streamer.recording ? t.streamer.stop : t.streamer.resume}
				busy={busy}
				onClick={() => void act()}
			>
				{streamer.recording ? <CircleStop /> : <CircleDot />}
			</IconButton>
			{dialog}
		</>
	);
}

/** A broadcast on air that isn't being recorded, first on the wall: it plays on Twitch. */
function OnAirTile({ data, channel, at }: { data: Page; channel: TileChannel; at: number }) {
	const t = useT();
	const { profile, streamer } = data;
	const live = profile?.live ?? streamer?.live ?? null;
	const viewers = live?.viewers ?? null;
	return (
		<StreamTile
			own
			eager
			opens={{ href: `https://www.twitch.tv/${channel.login}` }}
			channel={channel}
			title={live?.title ?? ''}
			game={live?.game ?? null}
			gameArt={live?.game_art_url ?? null}
			note={t.channel.watchOnTwitch}
			src={livePicture(channel.login, at)}
			fallback={<Film size={24} />}
			state={
				<>
					<PicMark
						tone="live"
						tip={live?.since ? t.streamers.liveSince(formatRelative(live.since)) : t.streamers.live}
					>
						{t.streamers.live}
					</PicMark>
					{streamer ? <CaptureMark streamer={streamer} at={at} /> : null}
				</>
			}
			length={viewers === null ? null : t.channel.viewers(formatShort(viewers))}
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

function StreamerSettings({ streamer }: { streamer: Streamer }) {
	const t = useT();
	const canManage = useCan('streamers.manage');
	const [settings, setSettings] = useState(false);
	if (!canManage) return null;
	return (
		<>
			<IconButton
				label={t.streamer.settings}
				onClick={() => {
					setSettings(true);
				}}
			>
				<Settings2 />
			</IconButton>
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
			length={<span data-tip={t.channel.views(formatNumber(video.views))}>{formatClock(video.duration_s)}</span>}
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
