/** Compact playback index returned by `/media/...?index=1`. */
export interface PlaybackIndex {
	/** Byte length of the init segment (`ftyp` + `moov`). */
	init_end: number;
	/** Recording duration in milliseconds. */
	duration_ms: number;
	/** RFC 6381 MIME string for `MediaSource.isTypeSupported`. */
	mime: string;
	/** Fragments as `[time_ms, byte_offset, byte_len]`. */
	fragments: [number, number, number][];
}

export interface PreviewContext {
	url: string;
	index: PlaybackIndex;
	initBytes: Uint8Array<ArrayBuffer>;
}

/** Maximum retry attempts for transient network errors (403/404 are never retried). */
const MAX_RETRIES = 5;

/** Appends a query flag (`index=1`, `hls=1`, `frame=...`) to a signed media URL. */
export function mediaParam(url: string, query: string): string {
	return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}

/** Returns `MediaSource` or Safari iOS 17.1+ `ManagedMediaSource`, if available. */
export function mediaSourceCtor(): { ctor: typeof MediaSource; managed: boolean } | null {
	if (typeof MediaSource !== 'undefined') return { ctor: MediaSource, managed: false };
	const managed = (globalThis as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource;
	if (managed) return { ctor: managed, managed: true };
	return null;
}

/** Binary search: index of the last fragment whose start time is `<= seconds` (or 0). */
export function fragmentIndexAt(fragments: [number, number, number][], seconds: number): number {
	if (fragments.length === 0) return -1;
	const targetMs = Math.max(0, seconds * 1000);
	let low = 0;
	let high = fragments.length - 1;
	let best = 0;
	while (low <= high) {
		const mid = (low + high) >> 1;
		const timeMs = fragments[mid]?.[0] ?? 0;
		if (timeMs <= targetMs) {
			best = mid;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}
	return best;
}

/**
 * Groups contiguous fragments starting at `fromIndex` into one bounded HTTP Range request.
 * On fastStart (initial load or right after a seek), fetches just 1 fragment for instant display.
 */
export function nextFragmentBatch(
	fragments: [number, number, number][],
	fromIndex: number,
	options: { fastStart: boolean; maxBytes: number; maxSeconds: number },
): { startIndex: number; endIndex: number; byteStart: number; byteEnd: number } | null {
	const first = fragments[fromIndex];
	if (!first) return null;
	const [firstTimeMs, byteStart, firstLen] = first;
	let endIndex = fromIndex;
	let byteEnd = byteStart + firstLen;
	if (options.fastStart) {
		return { startIndex: fromIndex, endIndex, byteStart, byteEnd };
	}
	const maxDurationMs = options.maxSeconds * 1000;
	while (endIndex + 1 < fragments.length) {
		const next = fragments[endIndex + 1];
		if (!next) break;
		const [nextTimeMs, nextOffset, nextLen] = next;
		// Only coalesce strictly contiguous fragments.
		if (nextOffset !== byteEnd) break;
		const nextTotalBytes = byteEnd + nextLen - byteStart;
		if (nextTotalBytes > options.maxBytes) break;
		if (nextTimeMs - firstTimeMs >= maxDurationMs) break;
		byteEnd += nextLen;
		endIndex += 1;
	}
	return { startIndex: fromIndex, endIndex, byteStart, byteEnd };
}

/** Returns the end of the buffered range covering `time` (with small tolerance), or `time` if unbuffered. */
export function bufferedAheadEnd(buffered: TimeRanges, time: number): number {
	const eps = 0.25;
	for (let i = 0; i < buffered.length; i++) {
		const start = buffered.start(i);
		const end = buffered.end(i);
		if (time >= start - eps && time <= end + eps) return Math.max(time, end);
	}
	return time;
}

export function isAbortError(error: unknown): boolean {
	return error instanceof DOMException
		? error.name === 'AbortError'
		: typeof error === 'object' && error !== null && (error as { name?: string }).name === 'AbortError';
}

export async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
	if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort);
			resolve();
		}, ms);
		const onAbort = () => {
			clearTimeout(timer);
			reject(new DOMException('Aborted', 'AbortError'));
		};
		signal?.addEventListener('abort', onAbort, { once: true });
	});
}

/** Fetches a media URL (optional bounded Range) with exponential backoff on transient errors. */
export async function fetchBytes(
	url: string,
	options: { range?: [number, number]; signal?: AbortSignal } = {},
): Promise<Uint8Array<ArrayBuffer>> {
	const headers: Record<string, string> = {};
	if (options.range) {
		headers.Range = `bytes=${options.range[0]}-${options.range[1] - 1}`;
	}
	let attempts = 0;
	for (;;) {
		try {
			// oxlint-disable-next-line no-await-in-loop
			const response = await fetch(url, { headers, signal: options.signal });
			if (response.status === 403 || response.status === 404 || response.status === 416) {
				void response.body?.cancel().catch(() => undefined);
				throw new Error(`HTTP ${response.status} fetching media`);
			}
			if (!response.ok) {
				void response.body?.cancel().catch(() => undefined);
				throw new Error(`HTTP ${response.status} fetching media`);
			}
			// oxlint-disable-next-line no-await-in-loop
			return new Uint8Array(await response.arrayBuffer());
		} catch (error) {
			if (options.signal?.aborted || isAbortError(error)) throw error;
			const msg = String(error);
			if (msg.includes('403') || msg.includes('404') || msg.includes('416')) throw error;
			if (attempts >= MAX_RETRIES) throw error;
			const delayMs = Math.min(8000, 500 * 2 ** attempts);
			attempts += 1;
			// oxlint-disable-next-line no-await-in-loop
			await sleep(delayMs, options.signal);
		}
	}
}

interface WireIndex {
	init_end: number;
	duration_ms: number;
	mime: string;
	dt: number[];
	len: number[];
	jumps?: [number, number][];
}

/** Expands the server's delta-encoded `?index=1` wire payload into `[time_ms, offset, len]` tuples. */
export function decodePlaybackIndex(wire: WireIndex): PlaybackIndex {
	const count = Math.min(wire.dt.length, wire.len.length);
	const jumpMap = wire.jumps ? new Map<number, number>(wire.jumps) : null;
	const fragments: [number, number, number][] = [];
	let timeMs = 0;
	let offset = wire.init_end;
	for (let i = 0; i < count; i++) {
		timeMs += wire.dt[i] ?? 0;
		const jumped = jumpMap?.get(i);
		if (jumped !== undefined) offset = jumped;
		const len = wire.len[i] ?? 0;
		fragments.push([timeMs, offset, len]);
		offset += len;
	}
	return { init_end: wire.init_end, duration_ms: wire.duration_ms, mime: wire.mime, fragments };
}

/** Fetches the JSON playback index with retry. */
export async function fetchPlaybackIndex(url: string, signal?: AbortSignal): Promise<PlaybackIndex> {
	const bytes = await fetchBytes(mediaParam(url, 'index=1'), { signal });
	const text = new TextDecoder().decode(bytes);
	return decodePlaybackIndex(JSON.parse(text) as WireIndex);
}

/** Waits for a `SourceBuffer` operation (`appendBuffer` or `remove`) to finish. */
export async function waitUpdate(buffer: SourceBuffer): Promise<void> {
	if (!buffer.updating) return;
	await new Promise<void>((resolve, reject) => {
		const cleanup = () => {
			buffer.removeEventListener('updateend', onEnd);
			buffer.removeEventListener('error', onErr);
			buffer.removeEventListener('abort', onEnd);
		};
		const onEnd = () => {
			cleanup();
			resolve();
		};
		const onErr = () => {
			cleanup();
			reject(new Error('SourceBuffer error'));
		};
		buffer.addEventListener('updateend', onEnd, { once: true });
		buffer.addEventListener('error', onErr, { once: true });
		buffer.addEventListener('abort', onEnd, { once: true });
	});
}

export async function appendBuffer(buffer: SourceBuffer, data: Uint8Array<ArrayBuffer>): Promise<void> {
	await waitUpdate(buffer);
	buffer.appendBuffer(data);
	await waitUpdate(buffer);
}

export async function removeRange(buffer: SourceBuffer, start: number, end: number): Promise<void> {
	if (end <= start) return;
	await waitUpdate(buffer);
	buffer.remove(start, end);
	await waitUpdate(buffer);
}
