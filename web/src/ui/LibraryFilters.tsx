import { SlidersHorizontal, X } from 'lucide-react';
import { Button, IconButton, Popover, Select, Switch } from 'xantoom-design/react';
import { useT } from '@/i18n';

export const sorts = ['latest', 'oldest', 'largest', 'longest'] as const;
export const periods = [1, 7, 30, 90] as const;

/** Kept in the address, so that coming back from playback finds the same list. */
export interface Filters {
	sort?: (typeof sorts)[number];
	days?: (typeof periods)[number];
	expiring?: true;
	game?: string;
}

type Change = (patch: { [K in keyof Filters]: Filters[K] | undefined }) => void;

export function parseFilters(search: Record<string, unknown>): Filters {
	const sort = sorts.find((value) => value === search.sort);
	const days = periods.find((value) => value === search.days);
	return {
		...(sort && sort !== 'latest' ? { sort } : {}),
		...(days ? { days } : {}),
		...(search.expiring === true ? { expiring: true } : {}),
		...(typeof search.game === 'string' && search.game ? { game: search.game.slice(0, 128) } : {}),
	};
}

export function LibraryFilters({
	value,
	trashed,
	change,
}: {
	value: Filters;
	/** The trash has its own expiry. */
	trashed: boolean;
	change: Change;
}) {
	const t = useT().filters;
	return (
		<Popover
			label={t.title}
			className="w-72 p-4"
			trigger={(props) => (
				<IconButton
					{...props}
					label={t.title}
					variant={undefined}
					aria-pressed={!!(value.sort ?? value.days ?? value.expiring)}
				>
					<SlidersHorizontal />
				</IconButton>
			)}
		>
			<div className="x-stack" data-gap="4">
				<Select
					label={t.sort}
					value={value.sort ?? 'latest'}
					onChange={(sort) => {
						change({ sort: sort === 'latest' ? undefined : sort });
					}}
					options={sorts.map((sort) => ({ value: sort, label: t[sort] }))}
				/>
				<Select
					label={t.period}
					value={String(value.days ?? 0)}
					onChange={(days) => {
						change({ days: periods.find((period) => String(period) === days) });
					}}
					options={[
						{ value: '0', label: t.any },
						...periods.map((days) => ({ value: String(days), label: t.days(days) })),
					]}
				/>
				{trashed ? null : (
					<Switch
						label={t.expiring}
						checked={!!value.expiring}
						onChange={(on) => {
							change({ expiring: on || undefined });
						}}
					/>
				)}
			</div>
		</Popover>
	);
}

/** The filters on, each with its way out. Sorting hides nothing, so it isn't one. */
export function ActiveFilters({ value, change }: { value: Filters; change: Change }) {
	const t = useT().filters;
	const active: [keyof Filters, string][] = [];
	if (value.game) active.push(['game', value.game]);
	if (value.days) active.push(['days', t.days(value.days)]);
	if (value.expiring) active.push(['expiring', t.expiring]);
	if (!active.length) return null;
	return (
		<ul className="flex flex-wrap gap-2">
			{active.map(([key, label]) => (
				<li key={key} className="min-w-0">
					<Button
						size="sm"
						className="max-w-full"
						aria-label={t.without(label)}
						onClick={() => {
							change({ [key]: undefined });
						}}
					>
						<span className="truncate">{label}</span>
						<X />
					</Button>
				</li>
			))}
		</ul>
	);
}
