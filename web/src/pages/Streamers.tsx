import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Film, Search, Tv } from 'lucide-react';
import { useMemo } from 'react';
import { Button } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { api, type LibraryItem, type LibraryPage, type Streamer } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import { compareNames } from '@/lib/format';
import { rows } from '@/lib/homeLayout';
import { streamersQuery } from '@/lib/queries';
import { useCan, useMe } from '@/lib/session';
import { Avatar } from '@/ui/Avatar';
import { livePicture, RecordedDeck, RecordingDeck } from '@/ui/Deck';
import { CaptureMark } from '@/ui/MediaStatus';
import { usePageTitle } from '@/ui/pageNavigation';
import { RecordingTile } from '@/ui/RecordingTile';
import { PageLoading } from '@/ui/Spinner';
import { EmptyState, LoadFailure } from '@/ui/States';
import { StreamTile } from '@/ui/StreamTile';
import { travel } from '@/ui/travel';
import { Wall } from '@/ui/Wall';
import { focusChannelSearch } from './ChannelSearch';

type Recorded = Streamer & { recording: NonNullable<Streamer['recording']> };
const isRecorded = (streamer: Streamer): streamer is Recorded => streamer.recording !== null;

/** The home page: who is followed, what is being recorded, and what is on the disk to watch. */
export function StreamersPage() {
	const t = useT();
	usePageTitle(t.nav.streamers);
	const canManage = useCan('streamers.manage');
	const { data, dataUpdatedAt, isPending, error, refetch, isFetching } = useQuery(streamersQuery);
	const sorted = useMemo(
		() =>
			(data ?? [])
				.toSorted((a, b) => compareNames(a.display_name, b.display_name))
				.toSorted((a, b) => audience(b) - audience(a)),
		[data],
	);
	const failure = error ? <LoadFailure error={error} retry={() => void refetch()} busy={isFetching} /> : null;

	return (
		<div className="page page-edges">
			<h1 className="sr-only">{t.streamers.title}</h1>
			{isPending ? (
				<PageLoading layout="channels" label={t.states.channels} />
			) : sorted.length > 0 ? (
				<>
					{failure}
					<Crew streamers={sorted} />
					<ToWatch
						recorded={sorted.filter(isRecorded)}
						anyOn={sorted.some((s) => s.monitored)}
						at={dataUpdatedAt}
					/>
				</>
			) : (
				(failure ?? (
					<EmptyState
						icon={Tv}
						title={t.streamers.emptyTitle}
						hint={canManage ? t.states.first : t.states.viewer}
					>
						{canManage ? (
							<Button variant="primary" onClick={focusChannelSearch}>
								<Search />
								{t.streamers.emptyAction}
							</Button>
						) : null}
					</EmptyState>
				))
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

/** Every streamer, by whether their broadcasts are recorded. That is changed on their page. */
function Crew({ streamers }: { streamers: Streamer[] }) {
	const t = useT();
	return (
		<div className="crew">
			{[
				{ title: t.streamers.recordingOn, of: streamers.filter((s) => s.monitored) },
				{ title: t.streamers.recordingOff, of: streamers.filter((s) => !s.monitored) },
			].map(({ title, of }) =>
				of.length > 0 ? (
					<nav key={title} aria-label={title}>
						<h2>{title}</h2>
						<ul>
							{of.map((streamer) => (
								<li key={streamer.id}>
									<Link
										to="/$login"
										params={{ login: streamer.login }}
										className="person"
										viewTransition
										onClick={travel('face')}
									>
										<Avatar
											src={streamer.avatar_url}
											name={streamer.display_name}
											size={80}
											live={streamer.live !== null}
											recording={streamer.recording !== null}
										/>
										<span>{streamer.display_name}</span>
									</Link>
								</li>
							))}
						</ul>
					</nav>
				) : null,
			)}
		</div>
	);
}

const channelOf = (item: LibraryItem) => ({ login: item.login, name: item.name, avatar: item.avatar_url });

/** What is being recorded or else a recording to watch, large, then what else is on the disk. */
function ToWatch({ recorded, anyOn, at }: { recorded: Recorded[]; anyOn: boolean; at: number }) {
	const t = useT();
	const me = useMe();
	// A recording that ends joins the list: asked again when who is being recorded changes.
	const ids = recorded.map(({ id }) => id).toSorted((a, b) => a - b);
	const { data, error, isPending, isFetching, failureCount, refetch } = useQuery({
		queryKey: ['library', me.id, 'home', ids],
		queryFn: async () => {
			const [resume, latest] = await Promise.all([
				api.get<LibraryPage>('/library?view=resume&limit=4'),
				api.get<LibraryPage>('/library?limit=9'),
			]);
			const begun = new Set(resume.items.map(({ id }) => id));
			return { resume: resume.items, latest: latest.items.filter(({ id }) => !begun.has(id)) };
		},
		placeholderData: keepPreviousData,
		staleTime: 0,
	});
	const { resume = [], latest = [] } = data ?? {};
	const [first, ...others] = recorded;
	const lead = first ? undefined : (resume[0] ?? latest.find((item) => item.chat_messages > 20) ?? latest[0]);
	const rest = [...resume, ...latest].filter((item) => item !== lead).slice(0, 4);

	return (
		<>
			{first && others.length > 0 ? (
				<Together recorded={recorded} at={at} />
			) : first ? (
				<RecordingDeck streamer={first} at={at} />
			) : lead ? (
				<RecordedDeck item={lead} channel={channelOf(lead)} now={at} />
			) : isPending && failureCount === 0 ? (
				<PageLoading layout="channels" label={t.states.library} />
			) : data ? (
				<EmptyState
					icon={Film}
					title={anyOn ? t.streamers.waitingTitle : t.streamers.noneTitle}
					hint={anyOn ? t.streamers.waitingHint : t.streamers.noneHint}
				/>
			) : null}
			{rest.length > 0 ? (
				<section className="page-section">
					<header className="page-section-head">
						<h2 className="section-title">{t.library.onDisk}</h2>
						<Link to="/-/library" className="x-link" viewTransition>
							{t.library.seeAll}
						</Link>
					</header>
					<Wall oneRow>
						{rest.map((item) => (
							<li key={item.id}>
								<RecordingTile item={item} channel={channelOf(item)} now={at} />
							</li>
						))}
					</Wall>
				</section>
			) : null}
			{error ? <LoadFailure error={error} retry={() => void refetch()} busy={isFetching} /> : null}
		</>
	);
}

/** Several recordings at once: all of them the same size, on lines that are always full. */
function Together({ recorded, at }: { recorded: Recorded[]; at: number }) {
	const t = useT();
	const spans = rows(recorded.length).flatMap((size) => Array<number>(size).fill(12 / size));
	return (
		<section className="page-section">
			<h2 className="section-title">{t.streamers.now}</h2>
			<ul className="together">
				{recorded.map((streamer, index) => (
					<li key={streamer.id} style={{ '--span': spans[index] } as React.CSSProperties}>
						<StreamTile
							opens={{ recording: streamer.recording.stream_id }}
							eager
							channel={{
								login: streamer.login,
								name: streamer.display_name,
								avatar: streamer.avatar_url,
							}}
							title={streamer.live?.title ?? ''}
							game={streamer.live?.game ?? null}
							gameArt={streamer.live?.game_art_url ?? null}
							src={livePicture(streamer.login, at)}
							fallback={<Film size={24} />}
							state={<CaptureMark streamer={streamer} at={at} />}
							length={formatBytes(streamer.recording.bytes)}
						/>
					</li>
				))}
			</ul>
		</section>
	);
}
