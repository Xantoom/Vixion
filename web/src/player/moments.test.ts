import { expect, test } from 'bun:test';
import { categories, clipUrl, curve, parseTime, peaks, timeText } from './moments';

test('clip times round trip across hours and preserve fractional seconds', () => {
	for (const ms of [0, 874, 59999, 60000, 3601001, 90123045]) expect(parseTime(timeText(ms))).toBe(ms);
	expect(parseTime('1:02,5')).toBe(62500);
	for (const invalid of ['', '-1', '1:60', '1:2:3:4', '1.5:2', '12:', '1e4']) expect(parseTime(invalid)).toBeNaN();
});
test('activity peaks are separated, in order, and more numerous in long recordings', () => {
	expect(peaks([0, 5, 4, 6, 0, 0, 4, 4, 0, 2, 0, 0, 3], 3_600_000)).toEqual([3, 6, 12]);
	const busy = Array.from({ length: 90 }, (_, i) => (i % 3 === 1 ? i : 0));
	expect(peaks(busy, 4 * 3_600_000)).toHaveLength(8);
	expect(peaks(busy, 20 * 3_600_000)).toHaveLength(12);
	expect(peaks([0, 0], 1000)).toEqual([]);
});
test('the viewers curve spans the recording and finds its peak', () => {
	expect(curve([], 1000).peak).toBeNull();
	const { path, peak, average } = curve(
		[
			[100, 10],
			[500, 40],
			[900, 10],
		],
		1000,
	);
	expect(path).toBe('M0 75L100 75L500 4L900 75L1000 75');
	expect(peak).toEqual([500, 40]);
	expect(average).toBe(20);
});

test('a clip downloads from the recording, cut to its times and named after it', () => {
	const url = 'http://vixion.test/media/1/2/3/abc/zerator_2026-12-21_Live.mp4?dl=1';
	const clip = { id: 1, title: 'Été : le 1/4 !', note: '', start_ms: 1000, end_ms: 9000 };
	expect(clipUrl(url, clip)).toBe(
		'http://vixion.test/media/1/2/3/abc/zerator_2026-12-21_Live_Ete_le_1_4.mp4?dl=1&from=1000&to=9000',
	);
});

test('categories add up across chapters, longest first', () => {
	const chapters = [
		{ at_ms: 0, game: 'Just Chatting' },
		{ at_ms: 1000, game: 'Fortnite' },
		{ at_ms: 9000, game: 'Just Chatting' },
		{ at_ms: 9500, game: null },
	];
	expect(categories(chapters, 12_000)).toEqual([
		['Fortnite', 8000],
		['Just Chatting', 1500],
	]);
});
