import { Users } from 'lucide-react';
import { Button } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { formatClock, formatNumber } from '@/lib/format';
import { curve } from './moments';

/** How many people watched on Twitch along the recording. Pressing the curve goes there. */
export function ViewerCurve({
	points,
	duration,
	onSeek,
}: {
	points: [number, number][];
	duration: number;
	onSeek: (ms: number) => void;
}) {
	const t = useT().moments;
	const { path, peak, average } = curve(points, duration);
	if (!peak) return null;
	return (
		<section className="x-stack" data-gap="2">
			<h3 className="text-sm flex items-center gap-2">
				<Users size={16} />
				{t.viewers}
			</h3>
			<svg
				aria-hidden
				preserveAspectRatio="none"
				viewBox="0 0 1000 100"
				className="h-14 w-full cursor-pointer rounded-xs text-accent"
				onClick={(event) => {
					const box = event.currentTarget.getBoundingClientRect();
					onSeek(Math.floor(((event.clientX - box.left) / box.width) * duration));
				}}
			>
				<path d={`${path}L1000 100L0 100Z`} fill="currentColor" opacity="0.16" />
				<path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
			</svg>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-muted x-tabular">
				<Button
					size="sm"
					className="x-tabular"
					data-tip={t.viewersPeak(formatNumber(peak[1]))}
					onClick={() => {
						onSeek(peak[0]);
					}}
				>
					{formatClock(peak[0] / 1000)}
				</Button>
				<span>{t.viewersPeak(formatNumber(peak[1]))}</span>
				<span>{t.viewersAverage(formatNumber(average))}</span>
			</div>
		</section>
	);
}
