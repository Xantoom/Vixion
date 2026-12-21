import { expect, test } from 'bun:test';
import { createVideoTaps } from './taps';

test('a double tap belongs to one location and one part of the picture', () => {
	const taps = createVideoTaps();
	const tap = (x: number, time: number) => {
		taps.down(x, 100, time);
		return taps.up(x, 101, time + 40, x / 300);
	};
	expect(tap(20, 0)).toBe('controls');
	expect(tap(90, 100)).toBe('controls');
	expect(tap(105, 200)).toBe('controls');
	expect(tap(110, 300)).toBe('fullscreen');
	expect(tap(230, 400)).toBe('controls');
	expect(tap(230, 800)).toBe('controls');
	expect(tap(236, 900)).toBe('forward');
	expect(tap(40, 1000)).toBe('controls');
	expect(tap(42, 1100)).toBe('back');
});

test('returning to the start of a drag, holding or cancelling cannot trigger a double tap', () => {
	const taps = createVideoTaps();
	taps.down(10, 10, 0);
	taps.move(10, 45);
	expect(taps.up(10, 10, 80, 0.1)).toBeNull();
	taps.down(10, 10, 100);
	expect(taps.up(10, 10, 650, 0.1)).toBeNull();
	taps.down(10, 10, 700);
	taps.cancel();
	expect(taps.up(10, 10, 740, 0.1)).toBeNull();
	taps.down(10, 10, 800);
	expect(taps.up(10, 10, 840, 0.1)).toBe('controls');
});
