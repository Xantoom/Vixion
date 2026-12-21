import { expect, test } from 'bun:test';
import { daily, daysOfSpace, rank } from './statistics';

const rows = [
	{ day: 7, id: 1, v: 6 },
	{ day: 7, id: 2, v: 10 },
	{ day: 9, id: 1, v: 5 },
];
test('daily series adds split recordings and distinguishes missing measurements from zero', () => {
	expect(daily(rows, 4, 9, (r) => r.v, 7)).toEqual([null, 16, 0, 5]);
	expect(daily(rows, 3, 9, (r) => r.v, Infinity)).toEqual([16, null, 5]);
	expect(daily(rows, 1, 9, () => 0, Infinity)).toEqual([0]);
});
test('channel totals are ranked after grouping', () => {
	expect(
		rank(
			rows,
			(r) => r.id,
			(r) => r.v,
		),
	).toEqual([
		[1, 11],
		[2, 10],
	]);
});

test('space left is told in days of recording, once there are enough days to go by', () => {
	const day = (n: number, received: number) => ({ day: n, received });
	expect(daysOfSpace(100, [day(9, 10), day(10, 10)], 10)).toBeNull();
	expect(daysOfSpace(100, [day(7, 30), day(10, 10)], 10)).toBe(10);
	expect(daysOfSpace(100, [day(1, 0)], 10)).toBeNull();
	expect(daysOfSpace(100, [], 10)).toBeNull();
});
