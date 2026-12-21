import { useQuery } from '@tanstack/react-query';
import { Eye, Search, Tv } from 'lucide-react';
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
import { ContinueWatching } from './Library';
import { StreamerList } from './StreamerList';

export function StreamersPage() {
	const t = useT();
	usePageTitle(t.nav.streamers);
	const canManage = useCan('streamers.manage');
	const { data, dataUpdatedAt, isPending, error, refetch, isFetching } = useQuery(streamersQuery);
	const [channels, recorded] = useMemo(() => {
		const sorted = (data ?? [])
			.toSorted((a, b) => compareNames(a.display_name, b.display_name))
			.toSorted((a, b) => audience(b) - audience(a));
		return [sorted, sorted.filter((streamer) => streamer.recording)] as const;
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
					<div className="home">
						<div className="x-stack" data-gap="10">
							<section className="x-stack">
								<h2 className="wall-title">{t.streamers.now}</h2>
								{recorded.length > 0 ? (
									<ul className="wall" data-few={recorded.length < 3 ? recorded.length : undefined}>
										{recorded.map((streamer) => (
											<li key={streamer.id}>
												<RecordedNow
													streamer={streamer}
													minute={Math.floor(dataUpdatedAt / PICTURE_LASTS)}
													lead={recorded.length < 3}
												/>
											</li>
										))}
									</ul>
								) : (
									<p className="text-fg-muted">{t.streamers.nothingNow}</p>
								)}
							</section>
							<ContinueWatching />
						</div>
						<StreamerList streamers={channels} />
					</div>
				</div>
			)}
		</div>
	);
}

/**
 * Who comes first: streamers being recorded, then on air, the most watched before. Audiences count by steps, so that two close channels
 * don't swap places at every refresh.
 */
const audience = ({ live, recording }: Streamer) =>
	(recording ? 100 : 0) + (live ? 1 + Math.round(Math.log2((live.viewers ?? 0) + 1)) : 0);

/** Twitch draws a new picture of a broadcast every five minutes. */
const PICTURE_LASTS = 5 * 60_000;

/** A broadcast being recorded: what it shows right now. It opens the channel: it plays once it is over. */
const RecordedNow = memo(function RecordedNow({
	streamer,
	minute,
	lead,
}: {
	streamer: Streamer;
	/** Changes when Twitch has a newer picture. */
	minute: number;
	lead: boolean;
}) {
	const t = useT();
	const { live } = streamer;
	return (
		<StreamTile
			lead={lead}
			eager
			channel={{
				login: streamer.login,
				name: streamer.display_name,
				avatar: streamer.avatar_url,
				live: live !== null,
			}}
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
					{live?.viewers == null ? null : (
						<TileMark
							tip={t.channel.viewers(formatNumber(live.viewers))}
							detail={t.streamers.liveSince(formatRelative(live.since))}
						>
							<Eye aria-hidden />
							<span aria-hidden>{formatShort(live.viewers)}</span>
							<span className="sr-only">{t.channel.viewers(formatNumber(live.viewers))}</span>
						</TileMark>
					)}
					<CaptureMark streamer={streamer} />
				</>
			}
		/>
	);
});
