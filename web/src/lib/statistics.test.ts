import { expect, test } from 'bun:test';
import { daily, rank } from './statistics';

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
