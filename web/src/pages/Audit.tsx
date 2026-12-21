import { useInfiniteQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SearchField, Button } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useMe } from '@/lib/session';
import { PageLoading } from '@/ui/Spinner';
import { NoMatches, EmptyState, LoadFailure } from '@/ui/States';

interface Entry {
	id: number;
	actor: string | null;
	action: string;
	detail: string | null;
	created_at: number;
}

export function Audit() {
	const me = useMe();
	const t = useT();
	const a = t.access;
	const [search, setSearch] = useState('');
	const [q, setQ] = useState('');
	const [days, setDays] = useState(365);
	const [action, setAction] = useState('');
	useEffect(() => {
		const timer = setTimeout(() => {
			setQ(search.trim());
		}, 250);
		return () => {
			clearTimeout(timer);
		};
	}, [search]);
	const list = useInfiniteQuery({
		queryKey: ['audit', me.id, q, action, days],
		initialPageParam: 0,
		queryFn: async ({ pageParam }) => {
			const params = new URLSearchParams({ q, action, days: String(days) });
			if (pageParam) params.set('before', String(pageParam));
			return api.get<{ items: Entry[]; more: boolean }>('/audit?' + params.toString());
		},
		getNextPageParam: (last) => (last.more ? last.items.at(-1)?.id : undefined),
		gcTime: 0,
	});
	const entries = list.data?.pages.flatMap((page) => page.items) ?? [];
	return (
		<div className="flex flex-col gap-6">
			<div className="flex flex-wrap gap-2">
				<SearchField
					clearLabel={t.common.clearSearch}
					className="basis-full md:flex-1 min-w-0"
					maxLength={120}
					value={search}
					onChange={setSearch}
					placeholder={a.findAudit}
					label={a.findAudit}
				/>
				<select
					aria-label={a.anyAction}
					className="x-select w-auto max-w-full"
					value={action}
					onChange={(e) => {
						setAction(e.target.value);
					}}
				>
					<option value="">{a.anyAction}</option>
					{Object.entries(a.actions).map(([key, title]) => (
						<option key={key} value={key}>
							{title}
						</option>
					))}
				</select>
				<select
					aria-label={t.stats.period}
					className="x-select w-auto"
					value={days}
					onChange={(e) => {
						setDays(Number(e.target.value));
					}}
				>
					{[1, 7, 30, 90, 365].map((n) => (
						<option key={n} value={n}>
							{t.common.days(n)}
						</option>
					))}
				</select>
			</div>
			{list.isPending ? (
				<PageLoading />
			) : entries.length ? (
				<ol className="divide-line divide-y border-line border-y">
					{entries.map((item) => (
						<li
							key={item.id}
							className="x-lazy grid gap-1 sm:gap-4 sm:grid-cols-[11rem_8rem_minmax(0,1fr)] py-3 text-sm [overflow-wrap:anywhere]"
						>
							<time
								className="text-fg-muted x-tabular"
								dateTime={new Date(item.created_at).toISOString()}
							>
								{formatDateTime(item.created_at)}
							</time>
							<span className="text-fg-muted">{item.actor ?? a.removed}</span>
							<div>
								<p data-tip={item.action} className="font-medium">
									{a.actions[item.action] ?? item.action}
								</p>
								{item.detail ? <p className="text-fg-muted mt-1">{item.detail}</p> : null}
							</div>
						</li>
					))}
				</ol>
			) : list.error ? null : q || action || days !== 365 ? (
				<NoMatches
					reset={() => {
						setSearch('');
						setQ('');
						setAction('');
						setDays(365);
					}}
				/>
			) : (
				<EmptyState icon={History} title={a.empty} />
			)}
			{list.error ? (
				<LoadFailure
					error={list.error}
					retry={() => void (list.isFetchNextPageError ? list.fetchNextPage() : list.refetch())}
					busy={list.isFetching}
				/>
			) : list.hasNextPage ? (
				<Button
					className="self-center"
					busy={list.isFetchingNextPage}
					onClick={() => void list.fetchNextPage()}
				>
					{a.more}
				</Button>
			) : null}
		</div>
	);
}
