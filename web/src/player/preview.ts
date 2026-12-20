import {
	type PreviewContext,
	appendBuffer,
	fetchBytes,
	fragmentIndexAt,
	isAbortError,
	mediaParam,
	mediaSourceCtor,
	removeRange,
} from './mse';

/** Width of a preview picture, in pixels: sharp at twice the size it is shown. */
const WIDTH = 320;
/** Pictures kept, by fragment offset: moving back over the bar shows them at once. */
const KEPT = 40;
/** Wait briefly before fetching a new preview so brushing across the bar triggers zero network traffic. */
const DEBOUNCE_MS = 100;

type Picture = HTMLCanvasElement;

/**
 * Native timeline preview: decodes a single-keyframe fMP4 fragment (`?frame=<offset>`, ~80-150 KiB)
 * using a detached `<video>` + `MediaSource` sharing the player's already-loaded index and init
 * segment. Zero external libraries, zero FFmpeg, works on every codec the browser plays.
 */
export function createPreview(getContext: () => Promise<PreviewContext | null>) {
	const kept = new Map<number, Picture>();
	let seq = 0;
	let wanted: { id: number; seconds: number; done: (picture: Picture | null) => void } | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let running = false;
	let closed = false;
	let activeAbort: AbortController | null = null;

	let decoder: {
		current: Promise<{
			context: PreviewContext;
			video: HTMLVideoElement;
			buffer: SourceBuffer;
			objectUrl: string;
			slot: number;
		} | null> | null;
	} = { current: null };

	const openDecoder = async () => {
		const msInfo = mediaSourceCtor();
		if (!msInfo) return null;
		const context = await getContext().catch(() => null);
		if (closed || !context || !msInfo.ctor.isTypeSupported(context.index.mime)) return null;

		const video = document.createElement('video');
		video.muted = true;
		video.playsInline = true;
		video.preload = 'auto';
		if (msInfo.managed) video.disableRemotePlayback = true;

		const ms = new msInfo.ctor();
		const objectUrl = URL.createObjectURL(ms);
		video.src = objectUrl;
		await new Promise<void>((resolve, reject) => {
			if (ms.readyState === 'open') {
				resolve();
				return;
			}
			ms.addEventListener(
				'sourceopen',
				() => {
					resolve();
				},
				{ once: true },
			);
			video.addEventListener(
				'error',
				() => {
					reject(new Error('preview MediaSource error'));
				},
				{ once: true },
			);
		});
		if (closed) {
			URL.revokeObjectURL(objectUrl);
			return null;
		}
		const buffer = ms.addSourceBuffer(context.index.mime);
		await appendBuffer(buffer, context.initBytes);
		if (closed) {
			URL.revokeObjectURL(objectUrl);
			return null;
		}
		return { context, video, buffer, objectUrl, slot: 0 };
	};

	const waitFrame = async (video: HTMLVideoElement, targetTime: number): Promise<boolean> => {
		return new Promise((resolve) => {
			const done = (ok: boolean) => {
				window.clearTimeout(timeout);
				video.removeEventListener('seeked', onReady);
				video.removeEventListener('loadeddata', onReady);
				video.removeEventListener('canplay', onReady);
				video.removeEventListener('error', onFail);
				resolve(ok);
			};
			const onReady = () => {
				if (video.readyState >= 2 && video.videoWidth > 0 && Math.abs(video.currentTime - targetTime) < 0.25) {
					done(true);
				}
			};
			const onFail = () => {
				done(false);
			};
			const timeout = window.setTimeout(() => {
				done(video.readyState >= 2 && video.videoWidth > 0);
			}, 2500);
			video.addEventListener('seeked', onReady);
			video.addEventListener('loadeddata', onReady);
			video.addEventListener('canplay', onReady);
			video.addEventListener('error', onFail);
			video.currentTime = targetTime;
			onReady();
		});
	};

	const picture = async (seconds: number): Promise<Picture | null> => {
		decoder.current ??= openDecoder().catch(() => null);
		const ready = await decoder.current;
		if (!ready || closed) return null;

		const fragIndex = fragmentIndexAt(ready.context.index.fragments, seconds);
		const frag = ready.context.index.fragments[fragIndex];
		if (!frag) return null;
		const offset = frag[1];
		const cached = kept.get(offset);
		if (cached) return cached;

		const abort = new AbortController();
		activeAbort = abort;
		let bytes: Uint8Array<ArrayBuffer>;
		try {
			bytes = await fetchBytes(mediaParam(ready.context.url, `frame=${offset}`), { signal: abort.signal });
		} catch (error) {
			if (isAbortError(error) || closed) return null;
			return null;
		} finally {
			if (activeAbort === abort) activeAbort = null;
		}
		if (closed) return null;

		// Place each decoded preview at a distinct integer timestamp (`slot`) so setting
		// `video.currentTime = slot` always triggers a fresh seek + frame paint in every browser.
		ready.slot += 1;
		const slot = ready.slot;
		if (slot > 2) {
			await removeRange(ready.buffer, 0, slot - 1).catch(() => undefined);
		}
		if (closed) return null;

		ready.buffer.timestampOffset = slot;
		await appendBuffer(ready.buffer, bytes);
		if (closed) return null;

		const decoded = await waitFrame(ready.video, slot);
		if (!decoded || closed || ready.video.videoWidth === 0 || ready.video.videoHeight === 0) return null;

		const height = Math.max(1, Math.round((WIDTH * ready.video.videoHeight) / ready.video.videoWidth));
		const canvas = document.createElement('canvas');
		canvas.width = WIDTH;
		canvas.height = height;
		canvas.getContext('2d')?.drawImage(ready.video, 0, 0, WIDTH, height);
		kept.set(offset, canvas);
		if (kept.size > KEPT) kept.delete(kept.keys().next().value ?? 0);
		return canvas;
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
				if (!closed && next.id === seq) next.done(found);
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
			const id = ++seq;
			wanted = { id, seconds, done };
			if (running) return;
			clearTimer();
			timer = setTimeout(() => {
				timer = null;
				if (!running) run();
			}, DEBOUNCE_MS);
		},
		/** Drops any pending hover request before it hits the network. */
		cancel() {
			seq += 1;
			clearTimer();
			wanted = null;
			activeAbort?.abort();
			activeAbort = null;
		},
		/** Releases the detached `<video>` and its MediaSource. */
		close() {
			closed = true;
			clearTimer();
			wanted = null;
			activeAbort?.abort();
			activeAbort = null;
			kept.clear();
			const pending = decoder.current;
			decoder.current = null;
			if (pending) {
				void pending.then((ready) => {
					if (!ready) return;
					ready.video.removeAttribute('src');
					ready.video.load();
					URL.revokeObjectURL(ready.objectUrl);
				});
			}
		},
	};
}

export type Preview = ReturnType<typeof createPreview>;
