import { expect, test } from 'bun:test';
import { rows } from './homeLayout';

test('several lines of tiles are all full', () => {
	expect([4, 5, 6, 7, 9, 13].map(rows)).toEqual([[4], [2, 3], [3, 3], [3, 4], [3, 3, 3], [3, 3, 3, 4]]);
	for (let count = 1; count <= 60; count++) {
		expect(rows(count).reduce((sum, size) => sum + size, 0)).toBe(count);
		if (count > 5) expect(rows(count).every((size) => size === 3 || size === 4)).toBe(true);
	}
});
