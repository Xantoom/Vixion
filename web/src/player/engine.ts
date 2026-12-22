import { AudioOutput } from './audio-output';
import {
	type PlaybackIndex,
	type PreviewContext,
	appendBuffer,
	bufferedAheadEnd,
	fetchBytes,
	fetchPlaybackIndex,
	fragmentIndexAt,
	isAbortError,
	mediaParam,
	mediaSourceCtor,
	nextFragmentBatch,
	removeRange,
	sleep,
	waitUpdate,
} from './mse';

export interface PlaybackState {
	playing: boolean;
	/** Playing, but waiting for data. */
	waiting: boolean;
	ended: boolean;
}

export type EngineError = 'decode' | 'open' | 'expired';

/** What the player's engine offers the studio interface. */
export interface Engine {
	onTime: (time: number) => void;
	onBuffered: (end: number) => void;
	onState: (state: PlaybackState) => void;
	onError: (error: EngineError) => void;
	/** The recording goes on: the video is now this long, in seconds. */
	onDuration: (seconds: number) => void;
	/** Resolves with the duration in seconds once the video can play. */
	readonly ready: Promise<number>;
	attach(container: HTMLElement): void;
	time(): number;
	play(): Promise<void>;
	pause(): void;
	seek(time: number): void;
	setVolume(level: number, muted: boolean): void;
	setCompressor(enabled: boolean): void;
	setSpeed(speed: number): void;
	togglePictureInPicture(): Promise<void>;
	/** The picture on screen, at the video's own size, as a PNG; null before the first one. */
	snapshot(): Promise<Blob | null>;
	/** Shared index and init segment so timeline previews need zero metadata requests. */
	previewContext(): Promise<PreviewContext | null>;
	/** The broadcast is over: nothing more is coming after what is recorded. */
	finish(): void;
	dispose(): void;
}

export interface EngineOptions {
	startAt?: number;
	autoplay?: boolean;
	/** Still being recorded: the video gets longer while it plays. */
	growing?: boolean;
}

/** Seconds of video to keep buffered ahead of the playhead. */
const TARGET_BUFFER_SECS = 25;
/** Seconds behind the playhead kept before trimming the SourceBuffer. */
const KEEP_BEHIND_SECS = 30;
/** Maximum bytes fetched in one coalesced Range request during steady playback. */
const MAX_BATCH_BYTES = 3 * 1024 * 1024;
/** Maximum seconds coalesced into one Range request during steady playback. */
const MAX_BATCH_SECS = 8;
/** How often what was recorded since is asked for, while a broadcast is still being recorded. */
const GROW_MS = 8_000;

async function canvasPng(canvas: HTMLCanvasElement): Promise<Blob | null> {
	return new Promise((resolve) => {
		try {
			canvas.toBlob(resolve, 'image/png');
		} catch {
			resolve(null);
		}
	});
}

/**
 * Native HTML5 `<video>` engine backed by Media Source Extensions (or `ManagedMediaSource` on
 * iOS Safari), with automatic fallback to native HLS (`?hls=1`) or progressive MP4.
 *
 * All decoding, hardware acceleration, colour management, A/V sync and PiP are handled natively
 * by the browser. Our code only feeds strictly bounded HTTP Range batches of fragments from the
 * server's compact fragment index (`?index=1`), giving instant seeking and smooth low-bandwidth
 * playback without any JS demuxer.
 */
class NativeEngine implements Engine {
	onTime: (time: number) => void = () => {};
	onBuffered: (end: number) => void = () => {};
	onState: (state: PlaybackState) => void = () => {};
	onError: (error: EngineError) => void = () => {};
	onDuration: (seconds: number) => void = () => {};
	readonly ready: Promise<number>;

	private readonly url: string;
	private readonly video: HTMLVideoElement;
	private context: AudioContext | null = null;
	private output: AudioOutput | null = null;
	private compressor = false;
	private level = { volume: 1, muted: false };
	private frame = 0;
	private readonly loop: () => void;

	private mediaSource: MediaSource | null = null;
	private objectUrl: string | null = null;
	private sourceBuffer: SourceBuffer | null = null;
	private index: PlaybackIndex | null = null;
	private initBytes: Uint8Array<ArrayBuffer> | null = null;
	private duration = 0;

	/** Next fragment index to feed into the SourceBuffer. */
	private nextFragment = 0;
	/** True right after opening or seeking: fetch a single fragment first for fast display. */
	private fastStart = true;
	private pumping = false;
	private generation = 0;
	private fetchAbort: AbortController | null = null;
	private pumpTimer = 0;
	/** Where the engine itself is moving the video, until it gets there. */
	private movingTo: number | null = null;
	private disposed = false;
	private growing: boolean;
	private growTimer = 0;
	private readonly growAbort = new AbortController();

	constructor(url: string, durationHint: number, { startAt = 0, growing = false }: EngineOptions) {
		this.url = url;
		this.growing = growing;
		this.duration = Math.max(0, durationHint);
		const video = document.createElement('video');
		video.className = 'block size-full object-contain';
		video.crossOrigin = 'anonymous';
		video.preload = 'metadata';
		video.playsInline = true;
		this.video = video;

		const emit = () => {
			this.onState({
				playing: !video.paused,
				waiting: !video.paused && (video.seeking || video.readyState < 3),
				ended: video.ended,
			});
		};
		for (const event of ['play', 'pause', 'waiting', 'playing', 'ended', 'canplay', 'seeking', 'seeked']) {
			video.addEventListener(event, emit);
		}
		video.addEventListener('progress', () => {
			this.reportBuffered();
		});
		// The browser's own controls (a floating window, an extension) move the video without `seek`.
		video.addEventListener('seeking', () => {
			const known = this.movingTo !== null && Math.abs(this.movingTo - video.currentTime) < 0.05;
			if (!known) this.refill(video.currentTime);
		});
		video.addEventListener('seeked', () => {
			this.movingTo = null;
			this.onTime(video.currentTime);
			this.reportBuffered();
			this.schedulePump(0);
		});
		video.addEventListener('timeupdate', () => {
			this.onTime(video.currentTime);
			this.schedulePump(0);
		});
		const tick = () => {
			this.frame = 0;
			if (video.paused || document.hidden) return;
			this.onTime(video.currentTime);
			this.frame = requestAnimationFrame(tick);
		};
		this.loop = () => {
			if (this.frame === 0 && !video.paused && !document.hidden) {
				this.frame = requestAnimationFrame(tick);
			}
		};
		video.addEventListener('play', this.loop);
		document.addEventListener('visibilitychange', this.loop);

		this.ready = this.open(durationHint, startAt);
	}

	private async open(durationHint: number, startAt: number): Promise<number> {
		const msInfo = mediaSourceCtor();
		const abort = new AbortController();
		this.fetchAbort = abort;
		try {
			// Try MSE first when available: instant seeking + strictly bounded Range batches.
			if (msInfo) {
				let index = await fetchPlaybackIndex(this.url, abort.signal);
				// The first seconds of a broadcast are still on their way.
				while (this.growing && !this.disposed && index.fragments.length === 0) {
					// oxlint-disable-next-line no-await-in-loop
					await sleep(2000, abort.signal);
					// oxlint-disable-next-line no-await-in-loop
					index = await fetchPlaybackIndex(this.url, abort.signal);
				}
				if (this.disposed) return durationHint;
				if (index.fragments.length > 0 && msInfo.ctor.isTypeSupported(index.mime)) {
					return await this.openMse(msInfo, index, durationHint, startAt);
				}
			}
			// Fallback: native HLS byte-range playlist (Safari) or direct progressive MP4.
			return await this.openDirect(durationHint, startAt);
		} catch (error) {
			if (this.disposed || isAbortError(error)) return durationHint;
			if (String(error).includes('403')) {
				this.onError('expired');
				throw error;
			}
			// If index/MSE setup failed for another reason, fall back to direct <video> playback.
			try {
				return await this.openDirect(durationHint, startAt);
			} catch (directError) {
				if (!this.disposed) {
					console.error('[player] could not open the video', error, directError);
					this.onError('open');
				}
				throw directError;
			}
		}
	}

	private async openMse(
		msInfo: { ctor: typeof MediaSource; managed: boolean },
		index: PlaybackIndex,
		durationHint: number,
		startAt: number,
	): Promise<number> {
		this.index = index;
		const duration = Math.max(index.duration_ms / 1000, durationHint, 0);
		this.duration = duration;
		const target = startAt > 0 && (duration <= 0 || startAt < duration - 0.5) ? startAt : 0;

		const ms = new msInfo.ctor();
		this.mediaSource = ms;
		if (msInfo.managed) {
			// Safari's ManagedMediaSource requires disableRemotePlayback to fire `sourceopen`.
			this.video.disableRemotePlayback = true;
		}
		const objectUrl = URL.createObjectURL(ms);
		this.objectUrl = objectUrl;
		this.video.src = objectUrl;

		// Fetch the tiny init segment in parallel while waiting for `sourceopen`.
		const abort = new AbortController();
		this.fetchAbort = abort;
		const [initBytes] = await Promise.all([
			fetchBytes(this.url, { range: [0, index.init_end], signal: abort.signal }),
			new Promise<void>((resolve, reject) => {
				if (ms.readyState === 'open') {
					resolve();
					return;
				}
				const onOpen = () => {
					ms.removeEventListener('sourceopen', onOpen);
					resolve();
				};
				const onErr = () => {
					ms.removeEventListener('sourceopen', onOpen);
					reject(new Error('MediaSource failed to open'));
				};
				ms.addEventListener('sourceopen', onOpen, { once: true });
				this.video.addEventListener('error', onErr, { once: true });
			}),
		]);
		if (this.disposed) return duration;

		this.initBytes = initBytes;
		const buffer = ms.addSourceBuffer(index.mime);
		this.sourceBuffer = buffer;
		if (duration > 0 && Number.isFinite(duration)) {
			try {
				ms.duration = duration;
			} catch {
				// Some browsers adjust duration after the init segment is appended.
			}
		}
		await appendBuffer(buffer, initBytes);
		if (this.disposed) return duration;
		if (duration > 0 && Number.isFinite(duration) && ms.readyState === 'open') {
			try {
				ms.duration = duration;
			} catch {
				// Keep the duration parsed from the init segment.
			}
		}

		// Load the single fragment at `target` right away so the first picture appears fast.
		this.nextFragment = Math.max(0, fragmentIndexAt(index.fragments, target));
		this.fastStart = true;
		if (target > 0) {
			this.movingTo = target;
			this.video.currentTime = target;
		}
		await this.pumpOnce(this.generation);
		if (this.disposed) return duration;

		// Keep the buffer topped up in the background.
		this.schedulePump(0);
		this.scheduleGrow();
		return this.duration;
	}

	private scheduleGrow() {
		window.clearTimeout(this.growTimer);
		if (this.disposed || !this.growing) return;
		this.growTimer = window.setTimeout(() => {
			void this.grow().finally(() => {
				this.scheduleGrow();
			});
		}, GROW_MS);
	}

	/** Takes in what was recorded since the index was last read. */
	private async grow() {
		const { index, mediaSource, sourceBuffer } = this;
		if (!index || !mediaSource || !sourceBuffer) return;
		// The next try comes soon: a failed one is not worth a message.
		const next = await fetchPlaybackIndex(this.url, this.growAbort.signal).catch(() => null);
		if (this.disposed || !next || next.fragments.length <= index.fragments.length) return;
		// The same object: the timeline's previews hold it too.
		Object.assign(index, next);
		this.duration = next.duration_ms / 1000;
		try {
			await waitUpdate(sourceBuffer);
			if (mediaSource.readyState === 'open' && this.duration > mediaSource.duration)
				mediaSource.duration = this.duration;
		} catch {
			// Busy with an append, which makes it longer by itself.
		}
		this.onDuration(this.duration);
		this.schedulePump(0);
	}

	finish() {
		if (!this.growing) return;
		window.clearTimeout(this.growTimer);
		// One last look, for the end; only then can the video end too.
		void this.grow().finally(() => {
			this.growing = false;
			this.schedulePump(0);
		});
	}

	private async openDirect(durationHint: number, startAt: number): Promise<number> {
		const useHls = this.video.canPlayType('application/vnd.apple.mpegurl') !== '';
		this.video.src = useHls ? mediaParam(this.url, 'hls=1') : this.url;
		const length = await new Promise<number>((resolve, reject) => {
			this.video.addEventListener(
				'loadedmetadata',
				() => {
					const d =
						Number.isFinite(this.video.duration) && this.video.duration > 0
							? this.video.duration
							: durationHint;
					resolve(d);
				},
				{ once: true },
			);
			this.video.addEventListener(
				'error',
				() => {
					const code = this.video.error?.code;
					this.onError(
						code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED || code === MediaError.MEDIA_ERR_DECODE
							? 'decode'
							: 'open',
					);
					reject(new Error(this.video.error?.message ?? 'video error'));
				},
				{ once: true },
			);
		});
		this.duration = length;
		if (startAt > 0 && startAt < length - 0.5) {
			this.video.currentTime = startAt;
		}
		return length;
	}

	private schedulePump(delayMs: number) {
		if (this.disposed || !this.sourceBuffer || !this.index) return;
		if (this.pumpTimer !== 0) window.clearTimeout(this.pumpTimer);
		this.pumpTimer = window.setTimeout(() => {
			this.pumpTimer = 0;
			void this.pump(this.generation);
		}, delayMs);
	}

	private async pump(gen: number) {
		if (this.pumping || this.disposed || gen !== this.generation) return;
		this.pumping = true;
		try {
			while (!this.disposed && gen === this.generation) {
				// oxlint-disable-next-line no-await-in-loop
				const more = await this.pumpOnce(gen);
				if (!more) break;
			}
		} finally {
			this.pumping = false;
			if (!this.disposed && gen !== this.generation && this.pumpTimer === 0) {
				this.schedulePump(0);
			}
		}
	}

	/** Feeds one bounded batch of fragments when buffered data ahead is below TARGET_BUFFER_SECS. */
	private async pumpOnce(gen: number): Promise<boolean> {
		const index = this.index;
		const buffer = this.sourceBuffer;
		const ms = this.mediaSource;
		if (!index || !buffer || !ms || this.disposed || gen !== this.generation) return false;

		const now = this.video.currentTime;
		const aheadEnd = bufferedAheadEnd(this.video.buffered, now);
		// Skip fragments already covered by the buffered range around the playhead.
		while (this.nextFragment < index.fragments.length) {
			const frag = index.fragments[this.nextFragment];
			if (!frag) break;
			const nextFragTime = (index.fragments[this.nextFragment + 1]?.[0] ?? index.duration_ms) / 1000;
			if (nextFragTime <= aheadEnd - 0.05 && frag[0] / 1000 >= now - 2) {
				this.nextFragment += 1;
			} else {
				break;
			}
		}

		if (this.nextFragment >= index.fragments.length) {
			if (!this.growing && ms.readyState === 'open' && !buffer.updating) {
				try {
					ms.endOfStream();
				} catch {
					// Already ended or updating.
				}
			}
			return false;
		}

		// Enough buffered ahead already: wait until playback consumes more.
		if (!this.fastStart && aheadEnd - now >= TARGET_BUFFER_SECS) {
			return false;
		}

		// Evict old media far behind the playhead to keep RAM low.
		if (this.video.buffered.length > 0 && now - this.video.buffered.start(0) > KEEP_BEHIND_SECS + 5) {
			const trimTo = Math.max(0, now - KEEP_BEHIND_SECS);
			try {
				await removeRange(buffer, 0, trimTo);
			} catch {
				// Ignore transient remove errors.
			}
			if (this.disposed || gen !== this.generation) return false;
		}

		const batch = nextFragmentBatch(index.fragments, this.nextFragment, {
			fastStart: this.fastStart,
			maxBytes: MAX_BATCH_BYTES,
			maxSeconds: MAX_BATCH_SECS,
		});
		if (!batch) return false;

		const abort = new AbortController();
		this.fetchAbort = abort;
		let bytes: Uint8Array<ArrayBuffer>;
		try {
			bytes = await fetchBytes(this.url, { range: [batch.byteStart, batch.byteEnd], signal: abort.signal });
		} catch (error) {
			if (this.disposed || gen !== this.generation || isAbortError(error)) return false;
			if (String(error).includes('403')) {
				this.onError('expired');
				return false;
			}
			// Retry later after a brief pause.
			this.schedulePump(1500);
			return false;
		}
		if (this.disposed || gen !== this.generation) return false;

		try {
			await appendBuffer(buffer, bytes);
		} catch (error) {
			if (this.disposed || gen !== this.generation) return false;
			// QuotaExceededError: evict older buffer and retry once.
			if (error instanceof DOMException && error.name === 'QuotaExceededError') {
				const trimTo = Math.max(0, this.video.currentTime - 5);
				if (trimTo > 0) {
					await removeRange(buffer, 0, trimTo).catch(() => undefined);
					if (!this.disposed && gen === this.generation) {
						await appendBuffer(buffer, bytes).catch(() => undefined);
					}
				}
			} else {
				console.error('[player] SourceBuffer append failed', error);
				this.onError('decode');
				return false;
			}
		}

		if (this.disposed || gen !== this.generation) return false;
		this.nextFragment = batch.endIndex + 1;
		this.fastStart = false;
		this.reportBuffered();

		// Continue pumping if we still have room up to TARGET_BUFFER_SECS.
		const newAheadEnd = bufferedAheadEnd(this.video.buffered, this.video.currentTime);
		return newAheadEnd - this.video.currentTime < TARGET_BUFFER_SECS;
	}

	private reportBuffered() {
		this.onBuffered(bufferedAheadEnd(this.video.buffered, this.video.currentTime));
	}

	attach(container: HTMLElement) {
		container.replaceChildren(this.video);
	}

	async snapshot() {
		const { video } = this;
		if (video.readyState < 2 || !video.videoWidth) return null;
		const canvas = document.createElement('canvas');
		canvas.width = video.videoWidth;
		canvas.height = video.videoHeight;
		canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
		return canvasPng(canvas);
	}

	async previewContext(): Promise<PreviewContext | null> {
		await this.ready.catch(() => undefined);
		if (this.disposed || !this.index || !this.initBytes) return null;
		return { url: this.url, index: this.index, initBytes: this.initBytes };
	}

	time(): number {
		return this.video.currentTime;
	}

	async play() {
		await this.ready.catch(() => undefined);
		if (this.disposed) return;
		// Web Audio takes the element's sound on the first play, from a user gesture.
		if (!this.context) {
			try {
				this.context = new AudioContext({ latencyHint: 'playback' });
				const source = this.context.createMediaElementSource(this.video);
				const output = await AudioOutput.create(this.context);
				if (this.disposed) return;
				source.connect(output.inlet);
				this.output = output;
				output.setCompressor(this.compressor);
				output.setVolume(this.level.volume, this.level.muted);
				this.video.volume = 1;
				this.video.muted = false;
			} catch (error) {
				console.warn('[player] Web Audio unavailable, plain volume only', error);
			}
		}
		void this.context?.resume();
		await this.video.play().catch(() => undefined);
	}

	pause() {
		this.video.pause();
	}

	seek(time: number) {
		const target = Math.max(0, this.duration > 0 ? Math.min(this.duration, time) : time);
		this.movingTo = target;
		this.video.currentTime = target;
		this.onTime(target);
		this.refill(target);
	}

	/** Feeds the buffer from a new position. */
	private refill(target: number) {
		if (!this.index || !this.sourceBuffer) return;

		// Already buffered with margin ahead: instant seek with zero network traffic.
		const aheadEnd = bufferedAheadEnd(this.video.buffered, target);
		if (aheadEnd > target + 0.5) {
			this.nextFragment = Math.max(0, fragmentIndexAt(this.index.fragments, aheadEnd));
			this.schedulePump(0);
			return;
		}

		// Cancel in-flight prefetch and immediately fetch the exact target fragment.
		this.generation += 1;
		this.fetchAbort?.abort();
		this.nextFragment = Math.max(0, fragmentIndexAt(this.index.fragments, target));
		this.fastStart = true;
		this.schedulePump(0);
	}

	setVolume(volume: number, muted: boolean) {
		this.level = { volume, muted };
		if (this.output) {
			this.output.setVolume(volume, muted);
		} else {
			this.video.volume = volume ** 2;
			this.video.muted = muted;
		}
	}

	setSpeed(speed: number) {
		this.video.defaultPlaybackRate = speed;
		this.video.playbackRate = speed;
	}

	async togglePictureInPicture() {
		if (document.pictureInPictureElement === this.video) await document.exitPictureInPicture();
		else await this.video.requestPictureInPicture();
	}

	setCompressor(enabled: boolean) {
		this.compressor = enabled;
		this.output?.setCompressor(enabled);
	}

	dispose() {
		this.disposed = true;
		this.generation += 1;
		if (this.pumpTimer !== 0) window.clearTimeout(this.pumpTimer);
		window.clearTimeout(this.growTimer);
		this.growAbort.abort();
		this.fetchAbort?.abort();
		cancelAnimationFrame(this.frame);
		document.removeEventListener('visibilitychange', this.loop);
		this.video.pause();
		this.video.removeAttribute('src');
		this.video.load();
		if (this.objectUrl) {
			URL.revokeObjectURL(this.objectUrl);
			this.objectUrl = null;
		}
		void this.context?.close();
	}
}

export function createEngine(url: string, durationHint: number, options: EngineOptions = {}): Engine {
	return new NativeEngine(url, durationHint, options);
}
