import { useQuery } from '@tanstack/react-query';
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { Popover } from 'xantoom-design/react';
import { useT } from '@/i18n';
import type { Stats } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import { statsQuery } from '@/lib/queries';
import { useCan } from '@/lib/session';

type Space = Pick<Stats, 'bytes' | 'disk'>;

const others = ({ bytes, disk }: Space) => Math.max(0, disk.total - disk.free - bytes);

/** The disk the recordings are on: what Vixion takes of it, everything else, and the free part left empty. */
export function DiskMeter({ bytes, disk, low = false }: Space & { low?: boolean }) {
	const share = (value: number) => ({ '--share': `${(value / disk.total) * 100}%` }) as React.CSSProperties;
	return (
		<span className="disk-meter" data-low={low ? '' : undefined} aria-hidden>
			<span data-own style={share(bytes)} />
			<span style={share(others({ bytes, disk }))} />
		</span>
	);
}

/** In the bar of every page: the disk at a glance. Its figures show under the pointer, and stay after a press. */
export function DiskSpace() {
	const t = useT();
	const { data } = useQuery({ ...statsQuery, enabled: useCan('stats.view'), refetchInterval: 5 * 60_000 });
	const [shown, setShown] = useState<'no' | 'hovered' | 'pressed'>('no');
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(
		() => () => {
			clearTimeout(timer.current);
		},
		[],
	);
	if (!data?.disk.total) return null;

	const { bytes, disk, disk_low: low } = data;
	const room = t.stats.diskFree(formatBytes(disk.free), formatBytes(disk.total));
	/** Crossing the bar opens nothing, and the way from the button to the figures closes nothing. */
	const hover = {
		onPointerEnter: (event: PointerEvent) => {
			if (event.pointerType !== 'mouse') return;
			clearTimeout(timer.current);
			timer.current = setTimeout(() => {
				setShown((now) => (now === 'no' ? 'hovered' : now));
			}, 250);
		},
		onPointerLeave: (event: PointerEvent) => {
			if (event.pointerType !== 'mouse') return;
			clearTimeout(timer.current);
			timer.current = setTimeout(() => {
				setShown((now) => (now === 'hovered' ? 'no' : now));
			}, 200);
		},
	};
	return (
		<Popover
			label={t.nav.disk}
			open={shown !== 'no'}
			onOpenChange={(open) => {
				if (!open) setShown('no');
			}}
			trigger={(props) => (
				<button
					{...props}
					{...hover}
					type="button"
					className="disk-space"
					aria-label={`${t.nav.disk}, ${room}`}
					onClick={(event) => {
						// The state decides: figures already open under the pointer are kept, not closed.
						event.preventDefault();
						clearTimeout(timer.current);
						setShown(shown === 'pressed' ? 'no' : 'pressed');
					}}
				>
					<DiskMeter bytes={bytes} disk={disk} low={low} />
				</button>
			)}
		>
			<div className="disk-figures" data-low={low ? '' : undefined} {...hover}>
				<h2>{t.nav.disk}</h2>
				<p>{room}</p>
				<DiskMeter bytes={bytes} disk={disk} low={low} />
				<dl>
					<div>
						<dt>{t.nav.diskStreams}</dt>
						<dd>{formatBytes(bytes)}</dd>
					</div>
					<div>
						<dt>{t.stats.otherFiles}</dt>
						<dd>{formatBytes(others({ bytes, disk }))}</dd>
					</div>
					<div>
						<dt>{t.nav.diskFree}</dt>
						<dd>{formatBytes(disk.free)}</dd>
					</div>
				</dl>
			</div>
		</Popover>
	);
}
