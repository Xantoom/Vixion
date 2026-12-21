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
import { CaptureMark } from '@/ui/MediaStatus';
import { usePageTitle } from '@/ui/pageNavigation';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, LoadFailure } from '@/ui/States';
import { StreamTile, TileMark } from '@/ui/StreamTile';
import { focusChannelSearch } from './ChannelSearch';
import { HomeRecordings } from './Library';

export function StreamersPage() {
	const t = useT();
	usePageTitle(t.nav.streamers);
	const canManage = useCan('streamers.manage');
	const { data, dataUpdatedAt, isPending, error, refetch, isFetching } = useQuery(streamersQuery);
	const [live, offline] = useMemo(() => {
		const sorted = (data ?? []).toSorted((a, b) => compareNames(a.display_name, b.display_name));
		return [
			sorted.filter((s) => s.live || s.recording).toSorted((a, b) => weight(b) - weight(a)),
			sorted.filter((s) => !s.live && !s.recording),
		] as const;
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
							<ul className="wall" data-lead={live.length > 2 ? '' : undefined}>
								{live.map((streamer, index) => (
									<li key={streamer.id}>
										<LiveTile
											streamer={streamer}
											minute={Math.floor(dataUpdatedAt / PICTURE_LASTS)}
											lead={index === 0 && live.length > 2}
											eager={index < 6}
										/>
									</li>
								))}
							</ul>
						</section>
					) : null}
					<HomeRecordings />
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

/**
 * What comes first: channels being recorded, then the most watched. Audiences count by steps, so that two close
 * channels don't swap places at every refresh.
 */
const weight = ({ recording, live }: Streamer) =>
	(recording ? 100 : 0) + Math.round(Math.log2((live?.viewers ?? 0) + 1));

/** Twitch draws a new picture of a broadcast every five minutes. */
const PICTURE_LASTS = 5 * 60_000;

const LiveTile = memo(function LiveTile({
	streamer,
	minute,
	lead,
	eager,
}: {
	streamer: Streamer;
	/** Changes when Twitch has a newer picture. */
	minute: number;
	lead: boolean;
	eager: boolean;
}) {
	const t = useT();
	const { live } = streamer;
	return (
		<StreamTile
			lead={lead}
			eager={eager}
			channel={{ login: streamer.login, name: streamer.display_name, avatar: streamer.avatar_url }}
			title={live?.title ?? ''}
			game={live?.game ?? null}
			gameArt={live?.game_art_url ?? null}
			src={
				live
					? `https://static-cdn.jtvnw.net/previews-ttv/live_user_${streamer.login}-${lead ? '1280x720' : '640x360'}.jpg?t=${minute}`
					: null
			}
			fallback={<Avatar src={streamer.avatar_url} name={streamer.display_name} size={72} />}
			marks={
				<>
					{live ? (
						<TileMark
							tip={t.streamers.liveSince(formatRelative(live.since))}
							detail={live.viewers == null ? undefined : t.channel.viewers(formatNumber(live.viewers))}
						>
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
		/>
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
			data-tip={streamer.monitored ? t.streamers.monitoredTip : t.streamers.offTip}
			data-tip-sub={
				streamer.last_stream_at ? t.channel.lastLive(formatRelative(streamer.last_stream_at)) : undefined
			}
		>
			<Avatar src={streamer.avatar_url} name={streamer.display_name} size={64} />
			<span className="flex max-w-full flex-col text-center">
				<span className="tile-name">{streamer.display_name}</span>
				<span className="tile-note">
					{streamer.monitored
						? streamer.last_stream_at
							? formatRelative(streamer.last_stream_at)
							: t.channel.notWatched
						: t.streamers.off}
				</span>
			</span>
		</Link>
	);
}
