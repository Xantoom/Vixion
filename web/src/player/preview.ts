import { CanvasSink, EncodedPacketSink, Input, type InputVideoTrack, MP4 } from 'mediabunny';
import { createBoundedSource } from './source';

/** Width of a preview picture, in pixels: sharp at twice the size it is shown. */
const WIDTH = 320;
/** Pictures kept, by keyframe: moving back over the bar shows them at once. About 230 kB each. */
const KEPT = 40;
/** Wait briefly before fetching a new preview so brushing across the bar triggers zero network traffic. */
const DEBOUNCE_MS = 100;

type Picture = HTMLCanvasElement | OffscreenCanvas;

/**
 * Pictures of a recording at any time, for the timeline under the pointer. Only keyframes are
 * decoded (a few every minute, each read on its own from the file), so the picture shown is the
 * keyframe before the time asked: a second or two early at most. Shares the player's already-open
 * video track (index and cache) when available, debounces pointer movement, and asks one picture
 * at a time: the latest wanted, never a queue of stale ones.
 */
export function createPreview(url: string, getTrack?: () => Promise<InputVideoTrack | null> | null) {
	let sinks: Promise<{ packets: EncodedPacketSink; frames: CanvasSink } | null> | null = null;
	let ownInput: Input | null = null;
	const kept = new Map<number, Picture>();
	let wanted: { seconds: number; done: (picture: Picture | null) => void } | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let running = false;
	let closed = false;

	const open = async () => {
		let track = getTrack ? ((await getTrack()?.catch(() => null)) ?? null) : null;
		if (closed) return null;
		if (!track) {
			ownInput = new Input({
				source: createBoundedSource(url, { maxCacheSize: 8 * 1024 * 1024 }),
				formats: [MP4],
			});
			track = await ownInput.getPrimaryVideoTrack();
			if (closed) return null;
		}
		if (!track || !(await track.canDecode())) return null;
		return { packets: new EncodedPacketSink(track), frames: new CanvasSink(track, { width: WIDTH }) };
	};

	const picture = async (seconds: number): Promise<Picture | null> => {
		sinks ??= open().catch(() => null);
		const ready = await sinks;
		if (!ready || closed) return null;
		const key = await ready.packets.getKeyPacket(seconds, { metadataOnly: true });
		if (!key || closed) return null;
		const found = kept.get(key.timestamp);
		if (found) return found;
		const frame = await ready.frames.getCanvas(key.timestamp);
		if (!frame || closed) return null;
		kept.set(key.timestamp, frame.canvas);
		if (kept.size > KEPT) kept.delete(kept.keys().next().value ?? 0);
		return frame.canvas;
	};

	const run = () => {
		const next = wanted;
		wanted = null;
		running = next !== null;
		if (!next || closed) {
			running = false;
			return;
		}
		void picture(next.seconds)
			.catch(() => null)
			.then((found) => {
				if (!closed) next.done(found);
				run();
			});
	};

	const clearTimer = () => {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
	};

	return {
		/** Asks for the picture at a time; `done` gets it, unless a later ask or `cancel` came first. */
		request(seconds: number, done: (picture: Picture | null) => void) {
			if (closed) return;
			wanted = { seconds, done };
			if (running) return;
			clearTimer();
			timer = setTimeout(() => {
				timer = null;
				if (!running) run();
			}, DEBOUNCE_MS);
		},
		/** Drops any pending hover request before it hits the network. */
		cancel() {
			clearTimer();
			wanted = null;
		},
		/** Lets the file go; asked again, it opens again. */
		close() {
			closed = true;
			clearTimer();
			wanted = null;
			kept.clear();
			ownInput?.dispose();
			ownInput = null;
			sinks = null;
		},
	};
}

export type Preview = ReturnType<typeof createPreview>;
