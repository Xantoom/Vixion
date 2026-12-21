type Point = { x: number; y: number; time: number };
type Tap = Point & { zone: 'back' | 'forward' | 'fullscreen' };

/** A second finger, a drag or a long press interrupts the pair. Distances are in CSS pixels. */
export function createVideoTaps() {
	let start: Point | null = null;
	let previous: Tap | null = null;
	function cancel() {
		start = null;
		previous = null;
	}
	function move(x: number, y: number) {
		if (start && Math.hypot(x - start.x, y - start.y) > 16) cancel();
	}
	return {
		cancel,
		move,
		down(x: number, y: number, time: number) {
			start = { x, y, time };
		},
		up(x: number, y: number, time: number, fraction: number) {
			move(x, y);
			if (!start || time - start.time > 450) {
				cancel();
				return null;
			}
			start = null;
			const zone = fraction < 1 / 3 ? 'back' : fraction > 2 / 3 ? 'forward' : 'fullscreen';
			if (
				previous &&
				time - previous.time < 320 &&
				previous.zone === zone &&
				Math.hypot(x - previous.x, y - previous.y) < 48
			) {
				previous = null;
				return zone;
			}
			previous = { x, y, time, zone };
			return 'controls';
		},
	};
}
