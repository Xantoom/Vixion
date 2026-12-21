import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Search, Tv } from 'lucide-react';
import { memo, useMemo } from 'react';
import { Button } from 'xantoom-design/react';
import { useT } from '@/i18n';
import type { Streamer } from '@/lib/api';
import { compareNames, formatNumber, formatRelative, formatShort } from '@/lib/format';
import { streamersQuery } from '@/lib/queries';
import { useCan } from '@/lib/session';
import { Avatar } from '@/ui/Avatar';
import { CaptureMark, useCaptureSummary } from '@/ui/MediaStatus';
import { usePageTitle } from '@/ui/pageNavigation';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, LoadFailure } from '@/ui/States';
import { Tile, TileMark } from '@/ui/Tile';
import { focusChannelSearch } from './ChannelSearch';
import { ContinueWatching } from './Library';

export function StreamersPage() {
	const t = useT();
	usePageTitle(t.nav.streamers);
	const canManage = useCan('streamers.manage');
	const { data, dataUpdatedAt, isPending, error, refetch, isFetching } = useQuery(streamersQuery);
	const [live, offline] = useMemo(() => {
		const sorted = (data ?? []).toSorted((a, b) => compareNames(a.display_name, b.display_name));
		return [sorted.filter((s) => s.live || s.recording), sorted.filter((s) => !s.live && !s.recording)] as const;
	}, [data]);

	return (
		<div className="mx-auto max-w-[120rem] px-4 pt-4 pb-16 sm:px-6 sm:pt-6">
			<h1 className="sr-only">{t.streamers.title}</h1>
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
							<h2 className="wall-title">{t.streamers.live}</h2>
							<ul className="wall">
								{live.map((streamer, index) => (
									<li key={streamer.id}>
										<LiveTile
											streamer={streamer}
											minute={Math.floor(dataUpdatedAt / PICTURE_LASTS)}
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
							<h2 className="wall-title">{t.streamers.offline}</h2>
							<ul className="faces">
								{offline.map((streamer) => (
									<li key={streamer.id}>
										<OfflineFace streamer={streamer} />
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

/** Twitch draws a new picture of a broadcast every five minutes. */
const PICTURE_LASTS = 5 * 60_000;

type Priority = 'high' | 'auto' | 'lazy';

const LiveTile = memo(function LiveTile({
	streamer,
	minute,
	priority,
}: {
	streamer: Streamer;
	/** Changes when Twitch has a newer picture. */
	minute: number;
	priority: Priority;
}) {
	const t = useT();
	const captureSummary = useCaptureSummary();
	const { live } = streamer;
	return (
		<Tile
			priority={priority}
			src={
				live
					? `https://static-cdn.jtvnw.net/previews-ttv/live_user_${streamer.login}-640x360.jpg?t=${minute}`
					: null
			}
			fallback={<Avatar src={streamer.avatar_url} name={streamer.display_name} size={72} />}
			marks={
				<>
					{live ? (
						<TileMark>
							<span className="tile-live" aria-hidden />
							<span className="sr-only">{t.streamers.live} </span>
							{live.viewers != null ? (
								<>
									<span aria-hidden>{formatShort(live.viewers)}</span>
									<span className="sr-only">{t.channel.viewers(formatNumber(live.viewers))}</span>
								</>
							) : null}
						</TileMark>
					) : null}
					<CaptureMark streamer={streamer} />
				</>
			}
		>
			<div className="tile-words">
				<Avatar src={streamer.avatar_url} name={streamer.display_name} size={36} className="max-sm:!size-7" />
				<div className="min-w-0">
					<h3 className="tile-name">
						<Link
							className="tile-link"
							to="/$login"
							params={{ login: streamer.login }}
							data-tip={live?.title || streamer.display_name}
							data-tip-sub={captureSummary(streamer)}
						>
							{streamer.display_name}
						</Link>
					</h3>
					{live?.title ? <p className="tile-title">{live.title}</p> : null}
					{live?.game ? <p className="tile-note">{live.game}</p> : null}
				</div>
			</div>
		</Tile>
	);
});

/** A channel that isn't live: its face, faded when nothing records it. */
function OfflineFace({ streamer }: { streamer: Streamer }) {
	const t = useT();
	return (
		<Link
			to="/$login"
			params={{ login: streamer.login }}
			className="face"
			data-off={streamer.monitored ? undefined : ''}
			data-tip={streamer.monitored ? t.streamers.streams(streamer.stream_count) : t.streamers.disabled}
		>
			<Avatar src={streamer.avatar_url} name={streamer.display_name} size={64} />
			<span className="flex max-w-full flex-col text-center">
				<span className="tile-name">{streamer.display_name}</span>
				{streamer.last_stream_at ? (
					<span className="tile-note">{formatRelative(streamer.last_stream_at)}</span>
				) : null}
			</span>
			{streamer.monitored ? null : <span className="sr-only">{t.streamers.disabled}</span>}
		</Link>
	);
}
