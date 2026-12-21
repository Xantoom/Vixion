import { expect, test } from 'bun:test';
import { parseTime, peaks, timeText } from './moments';

test('clip times round trip across hours and preserve fractional seconds', () => {
	for (const ms of [0, 874, 59999, 60000, 3601001, 90123045]) expect(parseTime(timeText(ms))).toBe(ms);
	expect(parseTime('1:02,5')).toBe(62500);
	for (const invalid of ['', '-1', '1:60', '1:2:3:4', '1.5:2', '12:', '1e4']) expect(parseTime(invalid)).toBeNaN();
});
test('activity peaks are separated, ranked and limited', () => {
	expect(peaks([0, 5, 4, 6, 0, 0, 4, 4, 0, 2, 0, 0, 3])).toEqual([3, 6, 12]);
	expect(peaks([0, 0])).toEqual([]);
});
