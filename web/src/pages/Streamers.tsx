import { useQuery } from '@tanstack/react-query';
import { Search, Tv } from 'lucide-react';
import { useMemo } from 'react';
import { Button } from 'xantoom-design/react';
import { useT } from '@/i18n';
import type { Streamer } from '@/lib/api';
import { compareNames } from '@/lib/format';
import { streamersQuery } from '@/lib/queries';
import { useCan } from '@/lib/session';
import { usePageTitle } from '@/ui/pageNavigation';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, LoadFailure } from '@/ui/States';
import { focusChannelSearch } from './ChannelSearch';
import { HomeWall } from './HomeWall';
import { StreamerAside } from './StreamerAside';

export function StreamersPage() {
	const t = useT();
	usePageTitle(t.nav.streamers);
	const canManage = useCan('streamers.manage');
	const { data, dataUpdatedAt, isPending, error, refetch, isFetching } = useQuery(streamersQuery);
	const [on, off, recorded] = useMemo(() => {
		const sorted = (data ?? [])
			.toSorted((a, b) => compareNames(a.display_name, b.display_name))
			.toSorted((a, b) => audience(b) - audience(a));
		return [
			sorted.filter((streamer) => streamer.monitored),
			sorted.filter((streamer) => !streamer.monitored),
			sorted.filter((streamer) => streamer.recording),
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
					<div className="railed">
						<StreamerAside on={on} off={off} />
						<HomeWall recorded={recorded} anyOn={on.length > 0} now={dataUpdatedAt} />
					</div>
				</div>
			)}
		</div>
	);
}

/**
 * Who comes first: streamers being recorded, then on air, the most watched before. Audiences count by steps, so
 * that two close channels don't swap places at every refresh.
 */
const audience = ({ live, recording }: Streamer) =>
	(recording ? 100 : 0) + (live ? 1 + Math.round(Math.log2((live.viewers ?? 0) + 1)) : 0);
