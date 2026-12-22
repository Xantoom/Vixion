import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { type Alert, api } from '@/lib/api';
import { notify } from '@/lib/events';
import { useCan, useMe } from '@/lib/session';
import { useNotices } from '@/stores/notices';

/** The alerts, and how many still wait for someone, as this person chose to be told about them. */
export function useOpen() {
	const can = useCan('logs.view');
	const { id } = useMe();
	const [prefs] = useNotices();
	const { data } = useQuery({
		queryKey: ['alerts', id],
		queryFn: async () => api.get<Alert[]>('/alerts'),
		enabled: can,
		refetchInterval: 60_000,
	});
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const delay = prefs.until - Date.now();
		if (delay <= 0) return;
		const timer = setTimeout(() => {
			setNow(Date.now());
		}, delay + 1);
		return () => {
			clearTimeout(timer);
		};
	}, [prefs.until]);
	const count = can ? (data?.filter((a) => !a.resolved && notify(a, prefs, now)).length ?? 0) : 0;
	return { data, count };
}

export function useAlertCount(): number {
	return useOpen().count;
}
