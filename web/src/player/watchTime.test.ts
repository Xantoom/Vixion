import { expect, test } from 'bun:test';
import { WatchTime } from './watchTime';

test('watch time excludes pauses and buffering and is counted once per checkpoint', () => {
	const meter = new WatchTime();
	meter.setPlaying(true, 100);
	meter.setPlaying(false, 1100);
	meter.setPlaying(true, 5100);
	expect(meter.take(6100)).toBe(2000);
	expect(meter.take(6200)).toBe(100);
	meter.setPlaying(false, 6300);
	expect(meter.take(8000)).toBe(100);
	expect(meter.take(8100)).toBe(0);
	meter.setPlaying(true, 8200);
	expect(meter.take(100000)).toBe(60000);
});
