import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Eye, Gamepad2, HardDrive, MessageSquare, Search, Timer, Tv } from 'lucide-react';
import { memo, useMemo } from 'react';
import { Button } from 'xantoom-design/react';
import { useT } from '@/i18n';
import type { Streamer } from '@/lib/api';
import { compareNames, formatBytes, formatClock, formatQuality, formatNumber, formatRelative } from '@/lib/format';
import { streamersQuery } from '@/lib/queries';
import { useCan } from '@/lib/session';
import { Avatar } from '@/ui/Avatar';
import { LiveBadge, CaptureBadge } from '@/ui/MediaStatus';
import { usePageTitle } from '@/ui/pageNavigation';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, LoadFailure } from '@/ui/States';
import { focusChannelSearch } from './ChannelSearch';
import { ContinueWatching } from './Library';

export function StreamersPage() {
	const t = useT();
	usePageTitle(t.nav.streamers);
	const canManage = useCan('streamers.manage');
	const { data, isPending, error, refetch, isFetching } = useQuery(streamersQuery);
	const [live, offline] = useMemo(() => {
		const sorted = (data ?? []).toSorted((a, b) => compareNames(a.display_name, b.display_name));
		return [sorted.filter((s) => s.live || s.recording), sorted.filter((s) => !s.live && !s.recording)] as const;
	}, [data]);

	return (
		<div className="mx-auto max-w-[120rem] px-4 pt-6 pb-16 sm:px-6 sm:pt-10">
			<h1 className="page-title mb-6">
				{t.streamers.title}
				{data?.length ? <span className="x-count">{formatNumber(data.length)}</span> : null}
			</h1>
			{isPending ? (
				<PageLoading layout="channels" label={t.states.channels} />
			) : !data || (error && !data.length) ? (
				<LoadFailure error={error} retry={() => void refetch()} busy={isFetching} />
			) : data.length === 0 ? (
				<EmptyState
					icon={Tv}
					title={t.streamers.emptyTitle}
					hint={canManage ? t.states.first : t.states.viewer}
				>
					{canManage ? (
						<Button variant="primary" onClick={focusChannelSearch}>
							<Search size={17} />
							{t.streamers.emptyAction}
						</Button>
					) : null}
				</EmptyState>
			) : (
				<div className="x-stack" data-gap="10">
					{error ? <LoadFailure error={error} retry={() => void refetch()} busy={isFetching} /> : null}
					{live.length > 0 ? (
						<section className="x-stack">
							<h2 className="section-title">
								{t.streamers.live}
								<span className="x-count">{formatNumber(live.length)}</span>
							</h2>
							<ul className="x-grid [--x-min:20rem] gap-4 lg:gap-6" data-stretch="">
								{live.map((streamer, index) => (
									<li key={streamer.id}>
										<LiveCard
											streamer={streamer}
											priority={index === 0 ? 'high' : index < 6 ? 'auto' : 'lazy'}
										/>
									</li>
								))}
							</ul>
						</section>
					) : null}
					<ContinueWatching />
					{offline.length > 0 ? (
						<section className="x-stack">
							<h2 className="section-title">
								{t.streamers.offline}
								<span className="x-count">{formatNumber(offline.length)}</span>
							</h2>
							<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-x-6">
								{offline.map((streamer) => (
									<li key={streamer.id} className="border-line border-b">
										<Link
											to="/$login"
											params={{ login: streamer.login }}
											className="flex items-center gap-3 py-4 hover:text-accent"
										>
											<Avatar src={streamer.avatar_url} name={streamer.display_name} size={48} />
											<div className="min-w-0 flex-1">
												<div className="truncate text-md font-medium">
													{streamer.display_name}
												</div>
												<div className="text-sm text-fg-muted flex flex-wrap items-center gap-x-3 gap-y-1">
													<span>{t.streamers.streams(streamer.stream_count)}</span>
													{streamer.last_stream_at ? (
														<span data-tip={t.streamers.lastLiveTip}>
															{formatRelative(streamer.last_stream_at)}
														</span>
													) : null}
													{!streamer.monitored ? <CaptureBadge streamer={streamer} /> : null}
												</div>
											</div>
										</Link>
									</li>
								))}
							</ul>
						</section>
					) : null}
				</div>
			)}
		</div>
	);
}

type Priority = 'high' | 'auto' | 'lazy';

const LiveCard = memo(function LiveCard({ streamer, priority }: { streamer: Streamer; priority: Priority }) {
	const t = useT();
	const { recording, live } = streamer;
	const quality = recording ? formatQuality(recording.height, recording.fps, recording.codec) : '';
	return (
		<article className="x-card group overflow-hidden h-full p-0 gap-0" data-interactive="">
			{streamer.banner_url ? (
				<img
					src={streamer.banner_url}
					alt=""
					loading={priority === 'lazy' ? 'lazy' : 'eager'}
					fetchPriority={priority === 'high' ? 'high' : 'auto'}
					referrerPolicy="no-referrer"
					className="w-full aspect-[4/1] object-cover"
					key={streamer.banner_url}
					onError={(e) => {
						e.currentTarget.hidden = true;
					}}
				/>
			) : null}
			<div className="flex flex-col gap-3 p-4 flex-1">
				<div className="flex gap-3 items-center">
					<Avatar src={streamer.avatar_url} name={streamer.display_name} size={44} />
					<div className="min-w-0 flex-1">
						<div className="flex items-center gap-2">
							<h3 className="text-md truncate group-hover:text-accent">
								<Link
									className="x-card-link"
									to="/$login"
									params={{ login: streamer.login }}
									data-tip={streamer.display_name}
									data-tip-sub={live?.title || undefined}
								>
									{streamer.display_name}
								</Link>
							</h3>
							<LiveBadge />
						</div>
						<div className="mt-1 flex">
							<CaptureBadge streamer={streamer} />
						</div>
					</div>
				</div>
				{live?.title ? (
					<p className="line-clamp-2 text-md leading-snug [overflow-wrap:anywhere]">{live.title}</p>
				) : null}
				{live?.game || live?.viewers != null ? (
					<div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-muted">
						{live.game ? (
							<span className="inline-flex items-center gap-1.5 min-w-0">
								<Gamepad2 className="flex-none" size={16} aria-hidden />
								<span className="truncate">{live.game}</span>
							</span>
						) : null}
						{live.viewers != null ? (
							<span className="inline-flex items-center gap-1.5 ms-auto x-tabular">
								<Eye size={16} aria-hidden />
								{t.channel.viewers(formatNumber(live.viewers))}
							</span>
						) : null}
					</div>
				) : null}
			</div>
			{recording ? (
				<div className="capture-data">
					<span>
						<Timer aria-hidden />
						<span className="sr-only">{t.stream.recording} </span>
						{formatClock(recording.duration_ms / 1000)}
					</span>
					<span>
						<HardDrive aria-hidden />
						{formatBytes(recording.bytes)}
					</span>
					<span>
						<MessageSquare aria-hidden />
						<span className="sr-only">{t.stats.messages} </span>
						{formatNumber(recording.chat_messages)}
					</span>
					{quality ? <span className="ms-auto font-medium">{quality}</span> : null}
				</div>
			) : null}
		</article>
	);
});
