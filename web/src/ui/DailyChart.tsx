import { ChevronLeft, ChevronRight } from 'lucide-react';
import { type PointerEvent, useState } from 'react';
import { IconButton } from 'xantoom-design/react';
import { useLocale, useT } from '@/i18n';
import { DAY } from '@/lib/statistics';

interface ChartProps {
	label: string;
	today: number;
	values: (number | null)[];
	format: (value: number) => string;
	empty: string;
}

export function DailyChart({ label, today, values, format, empty }: ChartProps) {
	const t = useT().stats;
	const dates = new Intl.DateTimeFormat(useLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
	const last = values.length - 1;
	const date = (i: number) => dates.format((today - last + i) * DAY);
	const [offset, setOffset] = useState(0);
	const index = Math.max(0, last - offset);
	const select = (i: number) => {
		setOffset(last - Math.max(0, Math.min(last, i)));
	};
	const inspect = (event: PointerEvent<HTMLDivElement>) => {
		const box = event.currentTarget.getBoundingClientRect();
		select(Math.floor(((event.clientX - box.left) * values.length) / box.width));
	};
	const value = values[index];
	const peak = Math.max(0, ...values.map((v) => v ?? 0));
	const reading = value == null ? t.noSample : format(value);
	if (values.every((v) => v === null)) return <p className="text-sm text-fg-muted py-10">{empty}</p>;
	return (
		<figure className="flex flex-col gap-4 min-w-0">
			<figcaption className="flex items-center justify-between gap-2 x-tabular text-sm">
				<IconButton
					label={t.previous}
					disabled={index === 0}
					onClick={() => {
						select(index - 1);
					}}
				>
					<ChevronLeft size={16} />
				</IconButton>
				<div className="flex flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
					<span className="text-fg-muted">{date(index)} UTC</span>
					<strong className="ms-auto text-end [overflow-wrap:anywhere]">{reading}</strong>
				</div>
				<IconButton
					label={t.next}
					disabled={index === last}
					onClick={() => {
						select(index + 1);
					}}
				>
					<ChevronRight size={16} />
				</IconButton>
			</figcaption>
			<div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs text-fg-muted x-tabular">
				<div className="flex flex-col justify-between items-end">
					{peak > 0 ? <span>{format(peak)}</span> : <span />}
					<span>0</span>
				</div>
				<div
					role="slider"
					tabIndex={0}
					aria-label={label + ' · ' + t.day}
					aria-valuemin={1}
					aria-valuemax={last + 1}
					aria-valuenow={index + 1}
					aria-valuetext={date(index) + ' · ' + reading}
					onKeyDown={(e) => {
						const positions: Record<string, number> = {
							ArrowLeft: index - 1,
							ArrowRight: index + 1,
							ArrowUp: index + 1,
							ArrowDown: index - 1,
							Home: 0,
							End: last,
						};
						const next = positions[e.key];
						if (next !== undefined) {
							e.preventDefault();
							select(next);
						}
					}}
					onPointerMove={inspect}
					onPointerDown={inspect}
					className="relative cursor-crosshair touch-pan-y h-44 sm:h-56 flex border-line border-y focus-visible:outline-2 focus-visible:outline-accent"
				>
					{[25, 50, 75].map((y) => (
						<span
							key={y}
							className="absolute w-full border-t border-line border-dashed"
							style={{ top: y + '%' }}
						/>
					))}
					{values.map((v, i) => (
						<div
							key={date(i)}
							className={`relative flex-1 flex items-end justify-center ${index === i ? 'bg-accent-soft before:absolute before:inset-x-0 before:top-0 before:border-t-2 before:border-accent' : ''}`}
						>
							<span
								className={`max-w-16 ${last > 30 ? '' : 'rounded-t-xs'} ${v === null ? 'border-control-border border-t border-dashed' : index === i ? 'bg-accent' : 'bg-[var(--x-series-1)]'}`}
								style={{
									width: last > 30 ? 'calc(100% - 1px)' : '72%',
									height: v ? (v / peak) * 100 + '%' : v === null ? 5 : 1,
									minHeight: v ? 2 : 0,
								}}
							/>
						</div>
					))}
				</div>
				<div className="col-start-2 flex justify-between">
					<span>{date(0)}</span>
					<span>{date(Math.floor(last / 2))}</span>
					<span>{date(last)}</span>
				</div>
			</div>
		</figure>
	);
}
