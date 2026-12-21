import { formatClock } from '@/lib/format';

export interface Moment {
	id: number;
	title: string;
	note: string;
	start_ms: number;
	end_ms: number | null;
}

/** Where to download a clip as a file: the recording's own link, cut to the clip and named after it. */
export function clipUrl(download: string, clip: Moment) {
	const name = clip.title
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.replace(/[^\p{L}\p{N}-]+/gu, '_')
		.replace(/^_+|_+$/g, '');
	const file = `_${encodeURIComponent(name || 'clip')}.mp4?`;
	return `${download.replace('.mp4?', () => file)}&from=${clip.start_ms}&to=${clip.end_ms ?? clip.start_ms}`;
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

/** How long each category was on, longest first. */
export function categories(chapters: { at_ms: number; game: string | null }[], durationMs: number) {
	const played = new Map<string, number>();
	for (const [i, { at_ms, game }] of chapters.entries()) {
		const ms = Math.max(0, (chapters[i + 1]?.at_ms ?? durationMs) - at_ms);
		if (game) played.set(game, (played.get(game) ?? 0) + ms);
	}
	return [...played].sort((a, b) => b[1] - a[1]);
}

/** The viewers' curve as an SVG path in a 1000 × 100 box, held flat at both ends, with its peak and mean. */
export function curve(points: [number, number][], durationMs: number) {
	const first = points[0];
	const last = points.at(-1);
	if (!first || !last || durationMs <= 0) return { path: '', peak: null, average: 0 };
	let peak = first;
	let sum = 0;
	for (const point of points) {
		if (point[1] > peak[1]) peak = point;
		sum += point[1];
	}
	const y = (viewers: number) => Math.round(98 - (viewers / Math.max(1, peak[1])) * 94);
	const x = (ms: number) => Math.min(1000, Math.round((ms / durationMs) * 1000));
	const line = points.map(([ms, viewers]) => `L${x(ms)} ${y(viewers)}`).join('');
	return { path: `M0 ${y(first[1])}${line}L1000 ${y(last[1])}`, peak, average: Math.round(sum / points.length) };
}
