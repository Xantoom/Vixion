import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
	BadgeCheck,
	Bookmark,
	CalendarDays,
	CircleDot,
	CirclePause,
	CircleStop,
	ExternalLink,
	Eye,
	Film,
	Gamepad2,
	Play,
	Plus,
	Settings2,
	Timer,
	Trash2,
	TriangleAlert,
	Users,
} from 'lucide-react';
import { type FormEvent, type ReactNode, memo, useId, useState } from 'react';
import {
	SearchField,
	Button,
	type ConfirmOptions,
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
import {
	type ChannelPage as Page,
	type ChannelRules,
	type StreamSummary,
	type Streamer,
	type TwitchVideo,
	api,
} from '@/lib/api';
import {
	formatBytes,
	formatClock,
	formatDateFull,
	formatDateTime,
	formatDuration,
	formatNumber,
	formatQuality,
	formatRelative,
} from '@/lib/format';
import { useNow } from '@/lib/now';
import { forgetProgress, resumeAt, watched } from '@/lib/progress';
import { channelQuery, streamersQuery } from '@/lib/queries';
import { useCan, useRouteParams } from '@/lib/session';
import { boxArt } from '@/lib/twitch';
import { Avatar } from '@/ui/Avatar';
import { FormDialog } from '@/ui/FormDialog';
import { LibraryActions } from '@/ui/LibraryActions';
import { ArchiveBadges, CaptureBadge, RecordingBadge, WatchProgress } from '@/ui/MediaStatus';
import { usePageTitle } from '@/ui/pageNavigation';
import { RetentionMenu } from '@/ui/Retention';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, NoMatches } from '@/ui/States';
import { toast } from '@/ui/Toasts';
import { WordList } from '@/ui/WordList';
import { ChannelChats } from './ChannelChats';
import { ResourceError } from './NotFound';

function Meta({ icon, children, className = '' }: { icon: ReactNode; children: ReactNode; className?: string }) {
	return (
		<span className={`inline-flex min-w-0 items-center gap-1.5 ${className}`}>
			<span className="flex-none opacity-80">{icon}</span>
			<span className="truncate">{children}</span>
		</span>
	);
}

/** Cards past the first rows are laid out and painted only near the screen. */
const OFFSCREEN_FROM = 12;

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
	// Asked once here rather than by every card.
	const canKeep = useCan('streams.keep');
	const canDelete = useCan('streams.delete');
	const canManage = useCan('streamers.manage');
	// One question for the whole page, whichever card asks it.
	const [confirmDialog, ask] = useConfirm();

	if (isPending) return <PageLoading layout="screen" label={t.states.channel} />;
	if (error) return <ResourceError resource="channel" error={error} retry={() => void refetch()} busy={isFetching} />;
	const { profile, streamer, streams } = data;

	// The Twitch tab chosen earlier is gone while Twitch can't be reached.
	const chosen = tab === 'twitch' && !profile ? null : tab;
	const shown = chosen ?? (streamer && (streams.length > 0 || !profile?.videos.length) ? 'recordings' : 'twitch');

	const query = search.trim().toLowerCase();
	const filtered = streams.filter(
		(stream) =>
			(!kept || stream.keep_forever) &&
			(!resume || (stream.status !== 'recording' && resumeAt(stream) > 0)) &&
			(!query ||
				(stream.title || t.stream.untitled).toLowerCase().includes(query) ||
				stream.game?.toLowerCase().includes(query)),
	);

	const recordingsPanel = !streamer ? (
		<EmptyState icon={Film} title={t.channel.notWatched} hint={canManage ? t.states.watch : undefined} />
	) : streams.length === 0 ? (
		<EmptyState
			icon={streamer.monitored ? Film : CirclePause}
			title={streamer.monitored ? t.streamer.empty : t.streamer.emptyPaused}
			hint={streamer.monitored ? t.states.next : undefined}
		/>
	) : (
		<div className="x-stack" data-gap="6">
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
					<Play />
					{t.channel.resumeFilter}
				</Button>
				<Button
					aria-pressed={kept}
					onClick={() => {
						setKept(!kept);
					}}
				>
					<Bookmark />
					{t.channel.keptFilter}
				</Button>
				<span role="status" className="text-sm text-fg-muted x-tabular">
					{query || kept || resume ? t.streamers.streams(filtered.length) : null}
				</span>
			</div>
			{filtered.length === 0 ? (
				<NoMatches
					title={t.channel.noMatches}
					reset={() => {
						setSearch('');
						setResume(false);
						setKept(false);
					}}
				/>
			) : (
				<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-6 sm:gap-y-10">
					{filtered.map((stream, index) => (
						<li
							key={stream.id}
							style={{ '--x-index': index, '--x-lazy-size': '22rem' } as React.CSSProperties}
							className={index >= OFFSCREEN_FROM ? 'x-lazy' : undefined}
						>
							<StreamCard
								now={stream.expires_at ? dataUpdatedAt : 0}
								capture={streamer.recording?.stream_id === stream.id ? streamer.recording : null}
								stream={stream}
								login={login}
								canKeep={canKeep}
								canDelete={canDelete}
								streamerId={canManage ? streamer.id : null}
								ask={ask}
							/>
						</li>
					))}
				</ul>
			)}
		</div>
	);

	const twitchPanel =
		profile && profile.videos.length > 0 ? (
			<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-6 sm:gap-y-10">
				{profile.videos.map((video, index) => (
					<li
						key={video.id}
						style={{ '--x-index': index, '--x-lazy-size': '22rem' } as React.CSSProperties}
						className={index >= OFFSCREEN_FROM ? 'x-lazy' : undefined}
					>
						<VideoCard
							video={video}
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
		{
			id: 'recordings',
			label: (
				<>
					{t.channel.recordings}
					<span className="x-count bg-hover text-fg-muted x-tabular">{formatNumber(streams.length)}</span>
				</>
			),
			panel: recordingsPanel,
		},
		...(streamer && streams.some((stream) => stream.chat_messages > 0)
			? [{ id: 'chats', label: t.chat.all, panel: <ChannelChats streamerId={streamer.id} login={login} /> }]
			: []),
		...(profile
			? [
					{
						id: 'twitch',
						label: (
							<>
								{t.channel.twitchVideos}
								<span className="x-count bg-hover text-fg-muted x-tabular">
									{formatNumber(profile.videos.length)}
								</span>
							</>
						),
						panel: twitchPanel,
					},
				]
			: []),
	];

	return (
		<div className="pb-16">
			<Hero data={data} name={name} />
			<div className="mx-auto max-w-[120rem] px-4 sm:px-6">
				{!profile ? (
					<p className="text-sm text-warning mt-4 flex items-center gap-2">
						<TriangleAlert size={16} />
						{t.channel.twitchDown}
					</p>
				) : null}
				<LiveNow data={data} />
				<div className="mt-6 sm:mt-10">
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
			{confirmDialog}
		</div>
	);
}

/** The top of the page: the banner, who the channel is, and what can be done with it. */
function Hero({ data, name }: { data: Page; name: string }) {
	const t = useT();
	const { profile, streamer } = data;
	const avatar = streamer?.avatar_url ?? profile?.avatar_url ?? null;
	const banner = profile?.banner_url ?? streamer?.banner_url ?? null;
	const live = Boolean(profile?.live ?? streamer?.live) || streamer?.recording != null;
	const login = streamer?.login ?? profile?.login ?? '';

	return (
		<header>
			{banner ? (
				<div className="bg-raised-2 relative h-36 overflow-hidden sm:h-52 lg:h-64">
					<img
						src={banner}
						alt=""
						fetchPriority="high"
						referrerPolicy="no-referrer"
						className="size-full object-cover"
					/>
					<div className="from-bg via-bg/25 absolute inset-0 bg-gradient-to-t from-0% via-35% to-transparent to-70%" />
				</div>
			) : null}
			{/* The picture beside the name, the actions in the corner under the banner. */}
			<div className="mx-auto flex max-w-[120rem] flex-col gap-4 px-4 pt-6 sm:px-6">
				<div className="flex flex-wrap items-start justify-between gap-4 sm:flex-nowrap sm:gap-6">
					<div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-6">
						<Avatar
							src={avatar}
							name={name}
							size={112}
							live={live}
							className="max-sm:[--on-air-size:4rem]"
						/>
						<div className="flex min-w-0 flex-col gap-2">
							<h1 className="x-display max-sm:text-xl flex flex-wrap items-center gap-x-3 gap-y-2">
								<a
									href={`https://www.twitch.tv/${login}`}
									target="_blank"
									rel="noreferrer"
									data-tip={t.streamer.openTwitch}
									className="hover:text-accent flex max-w-full min-w-0 items-center"
								>
									<span className="[overflow-wrap:anywhere]">{name}</span>
								</a>
								{profile?.partner ? (
									<span data-tip={t.channel.partner} className="flex-none">
										<BadgeCheck size={28} className="text-accent" aria-label={t.channel.partner} />
									</span>
								) : null}
							</h1>
							<div className="text-sm text-fg-muted flex flex-wrap items-center gap-x-4 gap-y-2">
								{profile ? (
									<Meta icon={<Users size={16} />}>
										{t.channel.followers(formatNumber(profile.followers))}
									</Meta>
								) : null}
								{streamer ? (
									<Meta icon={<Film size={16} />}>{t.streamers.streams(streamer.stream_count)}</Meta>
								) : null}
								{streamer && (live || !streamer.monitored) ? (
									<CaptureBadge streamer={streamer} />
								) : null}
								{!live && (profile?.last_broadcast ?? streamer?.last_stream_at) ? (
									<Meta icon={<CalendarDays size={16} />}>
										{t.channel.lastLive(
											formatRelative(profile?.last_broadcast ?? streamer?.last_stream_at ?? 0),
										)}
									</Meta>
								) : null}
							</div>
						</div>
					</div>
					{/* The settings stay in the corner; adding a channel takes its own row on a phone. */}
					<div
						className={`flex flex-none items-center gap-1.5 ${streamer ? '' : 'max-sm:w-full max-sm:*:flex-1'}`}
					>
						{streamer ? <StreamerActions streamer={streamer} /> : <AddButton login={login} name={name} />}
					</div>
				</div>
			</div>
		</header>
	);
}

function LiveNow({ data }: { data: Page }) {
	const t = useT();
	const now = useNow();
	const client = useQueryClient();
	const canManage = useCan('streamers.manage');
	const { busy, run } = useAction('toast');
	const { profile, streamer } = data;
	const live = profile?.live;
	if (!live && !streamer?.live) return null;
	const title = live?.title ?? streamer?.live?.title ?? null;
	const game = live?.game ?? streamer?.live?.game ?? null;
	const viewers = live?.viewers ?? streamer?.live?.viewers ?? null;
	const since = live?.since ?? streamer?.live?.since ?? null;
	const login = streamer?.login ?? profile?.login ?? '';
	const href = `https://www.twitch.tv/${login}`;
	// Cut by hand while still on air: it can be taken up again, in the same stream.
	const resumable = canManage && streamer?.monitored && streamer.stopped && !streamer.recording;

	const resume = async () => {
		if (!streamer) return;
		await run(async () => {
			await api.post(`/streamers/${streamer.id}/resume`);
			await client.invalidateQueries({ queryKey: ['channel'] });
			toast.ok(t.streamer.resumed);
		});
	};

	return (
		<article className="x-card p-0 gap-0 mt-6 overflow-hidden md:flex-row" data-interactive="">
			{live?.preview_url ? (
				<div className="bg-raised-2 relative aspect-video flex-none md:w-80 lg:w-96">
					<img
						src={live.preview_url}
						alt=""
						referrerPolicy="no-referrer"
						className="size-full object-cover"
					/>
				</div>
			) : null}
			<div className="flex min-w-0 flex-1 flex-col gap-4 p-4 sm:p-6">
				<div className="flex min-w-0 items-start gap-4">
					{live?.game_art_url ? (
						<img
							src={live.game_art_url}
							alt=""
							referrerPolicy="no-referrer"
							className="bg-raised-2 aspect-[3/4] w-14 flex-none rounded-xs object-cover shadow-sm sm:w-16"
						/>
					) : null}
					<div className="flex min-w-0 flex-col gap-1.5">
						<h2 className="text-xl line-clamp-2 font-bold [overflow-wrap:anywhere]">
							{/* The whole card opens the broadcast; the buttons in it stay their own. */}
							<a href={href} target="_blank" rel="noreferrer" className="x-card-link hover:text-accent">
								{title ?? t.stream.untitled}
							</a>
						</h2>
						{game ? (
							<span className="text-sm text-fg-faint flex items-center gap-1.5">
								<Gamepad2 size={16} className="flex-none opacity-80" />
								<span className="truncate">{game}</span>
							</span>
						) : null}
					</div>
				</div>
				<div className="flex flex-wrap gap-x-4 gap-y-1 text-fg-muted text-sm x-tabular">
					{viewers != null ? (
						<Meta icon={<Eye size={16} />}>{t.channel.viewers(formatNumber(viewers))}</Meta>
					) : null}
					{since ? <Meta icon={<Timer size={16} />}>{formatDuration(now - since)}</Meta> : null}
				</div>
				<div className="mt-auto flex flex-wrap items-center justify-between gap-3">
					<span className="text-sm text-accent inline-flex items-center gap-1.5 font-medium">
						<ExternalLink size={16} />
						{t.channel.watchOnTwitch}
					</span>
					{resumable ? (
						<Button
							size="sm"
							variant="secondary"
							busy={busy}
							className="z-10"
							onClick={() => void resume()}
						>
							<CircleDot size={15} />
							{t.streamer.resume}
						</Button>
					) : null}
				</div>
			</div>
		</article>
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
				variant="secondary"
				className="max-sm:w-10 max-sm:px-0"
				onClick={() => {
					setSettings(true);
				}}
			>
				<Settings2 size={17} />
				{/* On a phone the icon alone, so the button keeps its corner beside the name. */}
				<span className="max-sm:sr-only">{t.streamer.settings}</span>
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

/** A small label laid on a picture. */
function Pill({ children }: { children: ReactNode }) {
	return (
		<span className="text-xs x-tabular inline-flex items-center gap-1.5 rounded-xs px-1.5 py-0.5 font-medium bg-black/70 text-white">
			{children}
		</span>
	);
}

/** A square button laid on a picture. */
function OverlayButton({
	label,
	onClick,
	pressed,
	danger = false,
	disabled,
	children,
}: {
	label: string;
	onClick: () => void;
	pressed?: boolean;
	danger?: boolean;
	disabled?: boolean;
	children: ReactNode;
}) {
	return (
		<button
			type="button"
			aria-label={label}
			data-tip={label}
			aria-pressed={pressed}
			disabled={disabled}
			onClick={onClick}
			className={`grid size-8 place-items-center pointer-coarse:size-11 rounded-sm bg-black/70 text-white media-press disabled:opacity-50 aria-pressed:bg-[var(--x-fill-2)] aria-pressed:text-[var(--x-on-fill)] ${danger ? 'hover:bg-danger-fill' : 'hover:bg-[var(--x-fill-2)] hover:text-[var(--x-on-fill)]'}`}
		>
			{children}
		</button>
	);
}

const CARD_TITLE = 'recording-title line-clamp-2';

/** Keep the date and size together when the category needs another line. */
function CardMeta({ at, game, extra }: { at: number | null; game: string | null; extra: string | null }) {
	return (
		<p className="text-sm text-fg-muted x-tabular flex flex-wrap min-w-0 items-baseline gap-x-3 gap-y-1">
			{at == null ? null : (
				<span data-tip={formatDateFull(at)} className="flex-none">
					{formatDateTime(at)}
				</span>
			)}
			{extra ? <span className="flex-none">{extra}</span> : null}
			{game ? (
				<span data-tip={game} data-tip-poster={boxArt(game, 144)} className="min-w-0 truncate">
					{game}
				</span>
			) : null}
		</p>
	);
}

/** Drawn again only when its recording changed: the page's refresh keeps the others as they were. */
const StreamCard = memo(function StreamCard({
	capture,
	now,
	stream,
	login,
	canKeep,
	canDelete,
	streamerId,
	ask,
}: {
	capture: Streamer['recording'];
	now: number;
	stream: StreamSummary;
	login: string;
	canKeep: boolean;
	canDelete: boolean;
	/** Set when the recording in progress may be cut. */
	streamerId: number | null;
	ask: (question: ConfirmOptions) => Promise<boolean>;
}) {
	const t = useT();
	const client = useQueryClient();
	const { busy: keeping, run } = useAction('toast');
	const recording = stream.status === 'recording';
	const refresh = async () => client.invalidateQueries({ queryKey: ['channel', login] });
	const params = { login, id: String(stream.id) };

	const toggleKeep = async () => {
		await run(async () => {
			await api.patch(`/streams/${stream.id}`, { keep_forever: !stream.keep_forever });
			await refresh();
		});
	};

	const removeStream = async () => {
		const ok = await ask({
			title: t.stream.deleteTitle,
			description: t.stream.deleteLead(title),
			icon: <Trash2 />,
			confirm: t.common.delete,
			cancel: t.common.cancel,
			tone: 'danger',
		});
		if (!ok) return;
		try {
			await api.delete(`/streams/${stream.id}`);
			forgetProgress([stream.id]);
			toast.ok(t.stream.deleted);
			await Promise.all([refresh(), client.invalidateQueries({ queryKey: streamersQuery.queryKey })]);
		} catch (error) {
			toast.error(error);
		}
	};

	const stopRecording = async () => {
		if (streamerId == null) return;
		const ok = await ask({
			title: t.streamer.stopTitle,
			description: t.streamer.stopLead,
			confirm: t.streamer.cut,
			cancel: t.common.cancel,
			tone: 'danger',
			icon: <CircleStop />,
		});
		if (!ok) return;
		try {
			await api.post(`/streamers/${streamerId}/stop`);
			await Promise.all([
				client.invalidateQueries({ queryKey: ['channel'] }),
				client.invalidateQueries({ queryKey: streamersQuery.queryKey }),
			]);
		} catch (error) {
			toast.error(error);
		}
	};

	const quality = formatQuality(
		capture?.height || stream.height,
		capture?.fps || stream.fps,
		capture?.codec || stream.video_codec,
	);
	const title = stream.title || t.stream.untitled;
	const progress = recording ? null : watched(stream);
	const bytes = capture?.bytes ?? stream.size_bytes;

	return (
		<article className="group flex flex-col gap-3">
			<div className="bg-raised-2 relative aspect-video overflow-hidden rounded-md">
				{stream.has_thumbnail ? (
					<img
						src={`/api/streams/${stream.id}/thumbnail`}
						alt=""
						loading="lazy"
						decoding="async"
						className={`size-full object-cover motion-safe:transition-[scale] motion-safe:duration-base motion-safe:ease-out ${recording ? 'opacity-50' : 'motion-safe:group-hover:scale-[1.03]'}`}
					/>
				) : recording ? null : (
					// No picture yet (or none could be taken): a quiet mark rather than an empty box.
					<span className="text-fg-faint/60 absolute inset-0 grid place-items-center" aria-hidden>
						<Film size={36} strokeWidth={1.5} />
					</span>
				)}
				{recording ? (
					<span className="absolute inset-0 grid place-items-center">
						<span className="bg-raised rounded-xs px-2 py-1">
							<RecordingBadge state={capture?.state ?? 'recording'} />
						</span>
					</span>
				) : (
					<Link to="/$login/$id" params={params} aria-label={title} className="group/play absolute inset-0">
						<span className="absolute inset-0 grid place-items-center bg-black/25 opacity-0 player-fade group-hover/play:opacity-100 group-focus-visible/play:opacity-100">
							<span className="grid size-14 place-items-center rounded-full bg-white/90 text-black shadow-lg">
								<Play size={24} fill="currentColor" className="ms-0.5" />
							</span>
						</span>
					</Link>
				)}
				{recording && streamerId != null ? (
					<span className="absolute top-2.5 right-2.5 z-10">
						<OverlayButton label={t.streamer.stop} danger onClick={() => void stopRecording()}>
							<CircleStop size={16} />
						</OverlayButton>
					</span>
				) : null}
				{!recording && (canKeep || canDelete) ? (
					<span className="absolute top-2.5 right-2.5 flex gap-1.5">
						{canDelete ? (
							<OverlayButton label={t.stream.delete} danger onClick={() => void removeStream()}>
								<Trash2 size={16} />
							</OverlayButton>
						) : null}
						{canKeep ? (
							<OverlayButton
								label={stream.keep_forever ? t.stream.unkeep : t.stream.keep}
								pressed={stream.keep_forever}
								disabled={keeping}
								onClick={() => void toggleKeep()}
							>
								<Bookmark size={16} fill={stream.keep_forever ? 'currentColor' : 'none'} />
							</OverlayButton>
						) : null}
					</span>
				) : null}
				<WatchProgress value={progress} />
				<span className="pointer-events-none absolute inset-x-2.5 bottom-3 flex items-end justify-between gap-2">
					{quality ? <Pill>{quality}</Pill> : <span />}
					<Pill>{formatClock((capture?.duration_ms ?? stream.duration_ms) / 1000)}</Pill>
				</span>
			</div>
			<div className="flex min-w-0 flex-col gap-2">
				{recording ? (
					<span className={CARD_TITLE}>{title}</span>
				) : (
					<div className="flex items-start gap-2">
						<Link
							to="/$login/$id"
							params={params}
							data-tip={title}
							data-tip-sub={formatDateFull(stream.started_at)}
							className={`${CARD_TITLE} min-w-0 flex-1 hover:text-accent`}
						>
							{title}
						</Link>
						<LibraryActions stream={stream} />
					</div>
				)}
				<CardMeta at={stream.started_at} game={stream.game} extra={bytes > 0 ? formatBytes(bytes) : null} />
				<ArchiveBadges now={now} stream={stream} finished={progress === 1} />
			</div>
		</article>
	);
});

/** A past broadcast still on Twitch: opens there. */
const VideoCard = memo(function VideoCard({ video, fallback }: { video: TwitchVideo; fallback: string | null }) {
	const t = useT();
	const thumbnail = video.thumbnail_url ?? fallback;
	const href = `https://www.twitch.tv/videos/${video.id}`;
	return (
		<article className="group flex flex-col gap-3">
			<a
				href={href}
				target="_blank"
				rel="noreferrer"
				className="bg-raised-2 relative block aspect-video overflow-hidden rounded-md"
				aria-label={video.title || t.stream.untitled}
			>
				{thumbnail ? (
					<img
						src={thumbnail}
						alt=""
						loading="lazy"
						referrerPolicy="no-referrer"
						className="size-full object-cover motion-safe:transition-[scale] motion-safe:duration-base motion-safe:ease-out motion-safe:group-hover:scale-[1.03]"
					/>
				) : null}
				<span className="absolute top-2.5 right-2.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
					<Pill>
						<ExternalLink size={13} />
						Twitch
					</Pill>
				</span>
				<span className="absolute right-2.5 bottom-2.5">
					<Pill>{formatClock(video.duration_s)}</Pill>
				</span>
			</a>
			<div className="flex min-w-0 flex-col gap-1.5">
				<a
					href={href}
					target="_blank"
					rel="noreferrer"
					className={`${CARD_TITLE} hover:text-accent`}
					data-tip={video.title}
					data-tip-sub={video.created_at ? formatDateFull(video.created_at) : t.streamer.openTwitch}
				>
					{video.title || t.stream.untitled}
				</a>
				<CardMeta at={video.created_at} game={video.game} extra={t.channel.views(formatNumber(video.views))} />
			</div>
		</article>
	);
});

/** Whether to record, how long streams stay, and deleting the streamer. */
function SettingsDialog({ streamer, onClose }: { streamer: Streamer; onClose: () => void }) {
	const t = useT();
	const client = useQueryClient();
	const navigate = useNavigate();
	const [monitored, setMonitored] = useState(streamer.monitored);
	// null follows the general setting, 0 keeps them for good.
	const [retention, setRetention] = useState<number | null>(streamer.retention_days);
	const [rules, setRules] = useState(streamer.rules);
	const { busy, run } = useAction('toast');
	const [confirmDialog, ask] = useConfirm();
	const formId = useId();
	const [open, setOpen] = useState(true);
	const fallback = streamer.default_retention_days;
	const edited =
		monitored !== streamer.monitored ||
		retention !== streamer.retention_days ||
		JSON.stringify(rules) !== JSON.stringify(streamer.rules);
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
			await api.patch(`/streamers/${streamer.id}`, { monitored, retention_days: retention, rules });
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
					<SettingRow label={t.streamer.recordLives}>
						{(control) => <Switch {...control} checked={monitored} onChange={setMonitored} />}
					</SettingRow>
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
