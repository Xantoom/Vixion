import { expect, test } from 'bun:test';
import { curve, parseTime, peaks, timeText } from './moments';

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
