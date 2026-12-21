import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Monitor, Smartphone, LogOut } from 'lucide-react';
import { useState } from 'react';
import { SearchField, Button, IconButton, useConfirm } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useMe } from '@/lib/session';
import { PageLoading } from '@/ui/Spinner';
import { NoMatches, LoadFailure } from '@/ui/States';
import { toast } from '@/ui/Toasts';

interface Device {
	id: string;
	user_id: number;
	username: string;
	agent: string | null;
	current: boolean;
	created_at: number;
	expires_at: number;
}

function deviceName(agent: string) {
	const browser = [
		['Edg/', 'Edge'],
		['Firefox/', 'Firefox'],
		['FxiOS/', 'Firefox'],
		['Chrome/', 'Chrome'],
		['CriOS/', 'Chrome'],
		['Safari/', 'Safari'],
	].find(([key]) => key && agent.includes(key))?.[1];
	const system = ['iPhone', 'iPad', 'Android', 'Windows', 'Macintosh', 'Linux'].find((name) => agent.includes(name));
	return [browser, system].filter(Boolean).join(' · ') || agent;
}

/** Fewer than this are seen at a glance: nothing to search. */
const WORTH_FILTERING = 9;

export function Sessions({ all }: { all: boolean }) {
	const me = useMe();
	const t = useT();
	const a = t.access;
	const [search, setSearch] = useState('');
	const [dialog, ask] = useConfirm();
	const { busy, run } = useAction('toast');
	const client = useQueryClient();
	const query = useQuery({
		queryKey: ['sessions', me.id, all],
		queryFn: async () => api.get<Device[]>('/sessions?all=' + all),
		refetchInterval: 30000,
		gcTime: 0,
	});
	if (query.isPending) return <PageLoading />;
	if (query.error)
		return <LoadFailure error={query.error} busy={query.isFetching} retry={() => void query.refetch()} />;
	const needle = search.trim().toLowerCase();
	const groups = new Map<number, Device[]>();
	for (const device of query.data) {
		if (
			needle &&
			![device.username, device.agent, deviceName(device.agent ?? '')].some((s) =>
				s?.toLowerCase().includes(needle),
			)
		)
			continue;
		const group = groups.get(device.user_id) ?? [];
		group.push(device);
		groups.set(device.user_id, group);
	}
	const filtered = [...groups];
	const revoke = async (device: Device, bulk: boolean) => {
		const self = device.user_id === me.id;
		const action = bulk ? (self ? a.others : a.all) : a.end;
		const description = bulk
			? self
				? a.keep
				: a.confirm
			: deviceName(device.agent ?? '') + ' · ' + formatDateTime(device.created_at);
		if (
			!(await ask({
				icon: <LogOut />,
				title: action + ' · ' + device.username,
				description,
				confirm: a.end,
				cancel: t.common.cancel,
				tone: 'danger',
			}))
		)
			return;
		await run(async () => {
			try {
				await api.post('/sessions/revoke', {
					scope: bulk ? 'others' : 'one',
					user_id: device.user_id,
					id: bulk ? undefined : device.id,
				});
				toast.ok(a.closed);
			} finally {
				await Promise.all(
					['sessions', 'audit'].map(async (key) => client.invalidateQueries({ queryKey: [key] })),
				);
			}
		});
	};
	return (
		<div className="flex flex-col gap-6 min-w-0">
			{dialog}
			{all && query.data.length >= WORTH_FILTERING ? (
				<SearchField
					clearLabel={t.common.clearSearch}
					value={search}
					onChange={setSearch}
					placeholder={a.findSession}
					label={a.findSession}
				/>
			) : null}
			{!filtered.length ? (
				<NoMatches
					reset={() => {
						setSearch('');
					}}
				/>
			) : null}
			{filtered.map(([id, devices]) => {
				const first = devices[0];
				if (!first) return null;
				return (
					<section key={id}>
						<div className="x-card-head mb-3">
							<h3 className="font-bold [overflow-wrap:anywhere]">
								{first.username} <span className="x-count">{devices.length}</span>
							</h3>
							{devices.length > 1 && (!needle || first.username.toLowerCase().includes(needle)) ? (
								<Button size="sm" disabled={busy} onClick={() => void revoke(first, true)}>
									{id === me.id ? a.others : a.all}
								</Button>
							) : null}
						</div>
						<ul className="border-y border-line divide-y divide-line">
							{devices.map((d) => (
								<li key={d.id} className="flex gap-3 items-start py-4">
									<span className="text-fg-faint mt-1">
										{/Android|iPhone|iPad/.test(d.agent ?? '') ? (
											<Smartphone size={18} />
										) : (
											<Monitor size={18} />
										)}
									</span>
									<div className="flex flex-col min-w-0 flex-1 gap-1 text-sm [overflow-wrap:anywhere]">
										<div className="flex flex-wrap gap-2 items-center font-medium">
											<span data-tip={d.agent ?? undefined}>
												{deviceName(d.agent ?? '') || a.unknown}
											</span>
											{d.current ? (
												<span className="x-badge" data-tone="success">
													<CircleCheck aria-hidden />
													{a.current}
												</span>
											) : null}
										</div>
										<div className="text-fg-muted x-tabular flex flex-wrap gap-x-4 gap-y-1">
											<span>
												{a.created} {formatDateTime(d.created_at)}
											</span>
											<span>
												{a.expires} {formatDateTime(d.expires_at)}
											</span>
										</div>
									</div>
									{!d.current ? (
										<IconButton disabled={busy} label={a.end} onClick={() => void revoke(d, false)}>
											<LogOut size={17} />
										</IconButton>
									) : null}
								</li>
							))}
						</ul>
					</section>
				);
			})}
		</div>
	);
}
