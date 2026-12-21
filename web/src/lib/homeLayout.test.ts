import { expect, test } from 'bun:test';
import { homeLines, rows } from './homeLayout';

const shape = (now: number, resume: number, latest: number) =>
	homeLines(now, resume, latest).map((line) => line.map(({ of, count, form }) => `${of} ${count} ${form}`));

test('the usual cases', () => {
	expect(shape(0, 0, 0)).toEqual([]);
	expect(shape(1, 0, 0)).toEqual([['now 1 strip']]);
	expect(shape(1, 1, 4)).toEqual([['now 1 tiles', 'resume 1 tiles'], ['latest 4 tiles']]);
	expect(shape(1, 0, 6)).toEqual([['now 1 tiles', 'latest 4 side']]);
	expect(shape(0, 1, 3)).toEqual([['resume 1 tiles', 'latest 3 side']]);
	expect(shape(2, 1, 0)).toEqual([['now 2 tiles', 'resume 1 tiles']]);
	expect(shape(5, 1, 9)).toEqual([['now 5 tiles'], ['resume 1 tiles', 'latest 3 tiles'], ['latest 4 tiles']]);
	expect(shape(0, 0, 9)).toEqual([['latest 8 tiles']]);
});

test('every count shows what is in progress, never the same thing twice, and fills its lines', () => {
	for (let now = 0; now <= 12; now++)
		for (let resume = 0; resume <= 8; resume++)
			for (let latest = 0; latest <= 12; latest++) {
				const lines = homeLines(now, resume, latest);
				const total = (kind: string) =>
					lines.flat().reduce((sum, block) => sum + (block.of === kind ? block.count : 0), 0);
				expect(total('now')).toBe(now);
				expect(total('resume')).toBe(Math.min(resume, 4));
				expect(total('latest')).toBeLessThanOrEqual(latest);
				expect(lines.every((line) => line.length <= 2 && line.every(({ count }) => count > 0))).toBe(true);
			}
});

test('several lines of tiles are all full', () => {
	expect([4, 5, 6, 7, 9, 13].map(rows)).toEqual([[4], [2, 3], [3, 3], [3, 4], [3, 3, 3], [3, 3, 3, 4]]);
	for (let count = 1; count <= 60; count++) {
		expect(rows(count).reduce((sum, size) => sum + size, 0)).toBe(count);
		if (count > 5) expect(rows(count).every((size) => size === 3 || size === 4)).toBe(true);
	}
});
