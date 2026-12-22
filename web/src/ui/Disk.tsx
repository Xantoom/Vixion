import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useT } from '@/i18n';
import type { Stats } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import { statsQuery } from '@/lib/queries';
import { useCan } from '@/lib/session';

type Space = Pick<Stats, 'bytes' | 'disk'>;

/** The disk the recordings are on: what Vixion takes of it, then everything else. */
export function DiskMeter({ bytes, disk, className = '' }: Space & { className?: string }) {
	const others = Math.max(0, disk.total - disk.free - bytes);
	const share = (value: number) => ({ '--share': `${(value / disk.total) * 100}%` }) as React.CSSProperties;
	return (
		<span className={`disk-meter ${className}`} aria-hidden>
			<span data-own style={share(bytes)} />
			<span style={share(others)} />
		</span>
	);
}

/** In the bar of every page: how much room is left for recordings. */
export function DiskSpace() {
	const t = useT();
	const canStats = useCan('stats.view');
	const canSettings = useCan('settings.manage');
	const { data } = useQuery({ ...statsQuery, enabled: canStats, refetchInterval: 5 * 60_000 });
	if (!data?.disk.total) return null;
	return (
		<Link
			to={canSettings ? '/admin/settings' : '/admin/stats'}
			className="disk-space"
			data-tip={t.nav.disk}
			viewTransition
		>
			<DiskMeter {...data} className="max-lg:hidden" />
			{t.nav.free(formatBytes(data.disk.free))}
		</Link>
	);
}
