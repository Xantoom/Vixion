import { formatClock } from '@/lib/format';

export interface Moment {
	id: number;
	title: string;
	note: string;
	start_ms: number;
	end_ms: number | null;
}

export function timeText(ms: number) {
	const value = Math.round(ms);
	return formatClock(value / 1000) + (value % 1000 ? '.' + String(value % 1000).padStart(3, '0') : '');
}

/** Seconds, m:ss or h:mm:ss, optionally with milliseconds. */
export function parseTime(text: string) {
	const parts = text.trim().replace(',', '.').split(':');
	if (parts.length > 3) return NaN;
	let total = 0;
	for (const [index, part] of parts.entries()) {
		const last = index === parts.length - 1;
		if (!(last ? /^\d+(?:\.\d{1,3})?$/ : /^\d+$/).test(part) || (index > 0 && Number(part) >= 60)) return NaN;
		total = total * 60 + Number(part);
	}
	return Math.round(total * 1000);
}

/** Separated local peaks in time order, not adjacent buckets from a single reaction: two an hour, from 3 to 12. */
export function peaks(counts: number[], durationMs: number) {
	const wanted = Math.min(12, Math.max(3, Math.round((durationMs / 3_600_000) * 2)));
	const candidates = counts
		.map((count, i) => ({ count, i }))
		.filter(({ count, i }) => count > 0 && count > (counts[i - 1] ?? 0) && count >= (counts[i + 1] ?? 0));
	const chosen: number[] = [];
	for (const { i } of candidates.sort((a, b) => b.count - a.count)) {
		if (chosen.every((index) => Math.abs(index - i) > 2)) chosen.push(i);
		if (chosen.length === wanted) break;
	}
	return chosen.sort((a, b) => a - b);
}
