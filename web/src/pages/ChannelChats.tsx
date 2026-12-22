import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, IconButton, SearchField, Select } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { api, type ChatLine } from '@/lib/api';
import { formatClock, formatDateFull } from '@/lib/format';
import { periods } from '@/ui/LibraryFilters';
import { PageLoading } from '@/ui/Spinner';
import { LoadFailure, NoMatches } from '@/ui/States';

interface Results {
	recordings: { id: number; title: string; started_at: number; hits: ChatLine[]; more: boolean }[];
	next: number | null;
}

/** Finds a message in the chats of all of a channel's recordings, newest first. */
export function ChannelChats({ streamerId, login }: { streamerId: number; login: string }) {
	const t = useT();
	const form = useRef<HTMLFormElement>(null);
	const [text, setText] = useState('');
	const [query, setQuery] = useState('');
	const [days, setDays] = useState('0');
	const results = useInfiniteQuery({
		queryKey: ['channel-chats', streamerId, query, days],
		enabled: !!query,
		initialPageParam: null as number | null,
		queryFn: async ({ pageParam }) =>
			api.get<Results>(
				`/streamers/${streamerId}/chat/search?q=${encodeURIComponent(query)}&days=${days}${pageParam === null ? '' : `&before=${pageParam}`}`,
			),
		getNextPageParam: (last) => last.next,
		staleTime: 60_000,
		gcTime: 60_000,
		retry: false,
	});
	const found = results.data?.pages.flatMap((page) => page.recordings) ?? [];
	const messages = found.reduce((total, recording) => total + recording.hits.length, 0);
	return (
		<div className="x-stack max-w-[60rem]" data-gap="6">
			<form
				ref={form}
				role="search"
				aria-label={t.moments.search}
				className="flex flex-wrap items-center gap-2"
				onSubmit={(event) => {
					event.preventDefault();
					setQuery(text.trim());
				}}
			>
				<div className="flex min-w-0 flex-[1_1_16rem] items-center gap-2">
					<SearchField
						clearLabel={t.common.clearSearch}
						label={t.moments.search}
						placeholder={t.moments.placeholder}
						value={text}
						onChange={(value) => {
							setText(value);
							if (value.trim() !== query) setQuery('');
						}}
						maxLength={128}
						className="min-w-0 flex-1"
					/>
					<IconButton type="submit" label={t.moments.go} disabled={!text.trim() || results.isFetching}>
						<ArrowRight />
					</IconButton>
				</div>
				<div className="w-full sm:w-48">
					<Select
						aria-label={t.filters.period}
						value={days}
						onChange={setDays}
						options={[
							{ value: '0', label: t.filters.any },
							...periods.map((period) => ({ value: String(period), label: t.filters.days(period) })),
						]}
					/>
				</div>
			</form>
			<p role="status" className="x-visually-hidden">
				{messages ? t.moments.shown(messages) : ''}
			</p>
			{!query ? (
				<p className="text-sm text-fg-muted">{t.moments.hint}</p>
			) : results.isPending ? (
				<PageLoading />
			) : results.data && !found.length ? (
				results.hasNextPage ? (
					<p className="text-sm text-fg-muted">{t.chat.noneYet}</p>
				) : (
					<NoMatches
						title={t.moments.none}
						reset={() => {
							setQuery('');
							setText('');
							form.current?.querySelector('input')?.focus();
						}}
					/>
				)
			) : null}
			{found.map((recording) => (
				<section key={recording.id} className="reveal x-stack x-lazy" data-gap="2">
					<h3 className="font-medium [overflow-wrap:anywhere]">
						<Link
							to="/$login/$id"
							params={{ login, id: String(recording.id) }}
							className="hover:text-accent"
						>
							{recording.title || t.stream.untitled}
						</Link>
						<span className="block font-regular text-sm text-fg-muted">
							{formatDateFull(recording.started_at)}
						</span>
					</h3>
					<ul className="divide-line divide-y">
						{recording.hits.map((line, index) => (
							<li key={line.i ?? index}>
								<Link
									to="/$login/$id"
									params={{ login, id: String(recording.id) }}
									hash={`t=${Math.floor(line.o / 1000)}`}
									data-tip={t.player.seekHere}
									className="flex gap-3 py-2 text-md hover:text-accent"
								>
									<span className="x-tabular text-accent">{formatClock(line.o / 1000)}</span>
									<span className="min-w-0 [overflow-wrap:anywhere]">
										<strong className="me-2">{line.n || line.u}</strong>
										{[line.s, line.m].filter(Boolean).join(' ')}
									</span>
								</Link>
							</li>
						))}
					</ul>
					{recording.more ? (
						<p className="text-sm text-fg-muted">{t.chat.more(recording.hits.length)}</p>
					) : null}
				</section>
			))}
			{results.error ? (
				<LoadFailure
					error={results.error}
					busy={results.isFetching}
					retry={() => void (results.isFetchNextPageError ? results.fetchNextPage() : results.refetch())}
				/>
			) : results.hasNextPage ? (
				<Button
					className="self-start"
					disabled={results.isFetching}
					onClick={() => void results.fetchNextPage()}
				>
					{t.chat.older}
				</Button>
			) : null}
		</div>
	);
}
