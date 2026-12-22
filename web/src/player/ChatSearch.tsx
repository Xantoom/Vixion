import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowRight, ExternalLink } from 'lucide-react';
import { useRef, useState } from 'react';
import { SearchField, Button, IconButton } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { api, type ChatLine } from '@/lib/api';
import { formatClock } from '@/lib/format';
import { PageLoading } from '@/ui/Spinner';
import { LoadFailure, NoMatches } from '@/ui/States';

interface Results {
	hits: ChatLine[];
	next: number | null;
}

export function ChatSearch({
	id,
	asked,
	onSeek,
}: {
	id: number;
	/** Searched at once, when the reader comes from someone's name. */
	asked: string;
	onSeek: (ms: number) => void;
}) {
	const t = useT();
	const form = useRef<HTMLFormElement>(null);
	const [text, setText] = useState(asked);
	const [query, setQuery] = useState(asked);
	const results = useInfiniteQuery({
		queryKey: ['chat-search', id, query],
		enabled: !!query,
		initialPageParam: 0,
		queryFn: async ({ pageParam }) =>
			api.get<Results>(`/streams/${id}/chat/search?q=${encodeURIComponent(query)}&cursor=${pageParam}`),
		getNextPageParam: (last) => last.next,
		staleTime: Infinity,
		gcTime: 60_000,
		retry: false,
	});
	const shown = results.data?.pages.reduce((total, page) => total + page.hits.length, 0) ?? 0;
	const login = /^@(\w+)$/.exec(query)?.[1];
	return (
		<>
			<p role="status" className="x-visually-hidden">
				{shown ? t.moments.shown(shown) : ''}
			</p>
			<form
				ref={form}
				role="search"
				aria-label={t.moments.search}
				className="flex items-center gap-2 p-3"
				onSubmit={(event) => {
					event.preventDefault();
					setQuery(text.trim());
				}}
			>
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
			</form>
			<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3" key={query}>
				{login ? (
					<a
						href={`https://www.twitch.tv/${login}`}
						target="_blank"
						rel="noreferrer"
						className="text-sm text-fg-muted hover:text-accent inline-flex items-center gap-1.5 py-1"
					>
						<ExternalLink size={14} aria-hidden />
						{t.chat.onTwitch(login)}
					</a>
				) : null}
				{!query ? (
					<p className="text-sm text-fg-muted py-4 text-center">{t.moments.hint}</p>
				) : results.isPending ? (
					<PageLoading />
				) : results.data?.pages[0]?.hits.length === 0 ? (
					<NoMatches
						title={t.moments.none}
						reset={() => {
							setQuery('');
							setText('');
							form.current?.querySelector('input')?.focus();
						}}
					/>
				) : null}
				<ul className="divide-line divide-y">
					{results.data?.pages.map((page, index) =>
						page.hits.map((line, i) => (
							<li className="x-lazy" key={line.i ?? `${index}-${i}`}>
								<button
									type="button"
									className="block w-full text-start text-md py-3 hover:text-accent [overflow-wrap:anywhere]"
									data-tip={t.moments.jump}
									onClick={() => {
										onSeek(line.o);
									}}
								>
									<span className="text-accent x-tabular me-2">{formatClock(line.o / 1000)}</span>
									<strong>{line.n || line.u}</strong>
									<span className="block mt-1 whitespace-pre-wrap">
										{[line.s, line.m].filter(Boolean).join(' ')}
									</span>
								</button>
							</li>
						)),
					)}
				</ul>
				{results.error ? (
					<LoadFailure
						error={results.error}
						busy={results.isFetching}
						retry={() => void (results.isFetchNextPageError ? results.fetchNextPage() : results.refetch())}
					/>
				) : results.hasNextPage ? (
					<Button disabled={results.isFetching} onClick={() => void results.fetchNextPage()}>
						{t.library.more}
					</Button>
				) : null}
			</div>
		</>
	);
}
