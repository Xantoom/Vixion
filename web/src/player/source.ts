import { CustomSource } from 'mediabunny';

/** Initial probe size: matches Mediabunny's 512 KiB network prefetch floor so `ftyp`, `moov` and file size come in one request. */
const HEAD_BYTES = 512 * 1024;
/** Tail read size: covers `mfro` and the full `mfra` seek index for recordings up to ~7 hours in one request. */
const TAIL_BYTES = 512 * 1024;
/** Cap per HTTP Range request so a seek never waits behind a multi-megabyte prefetch on slow links. */
const MAX_RANGE_BYTES = 2 * 1024 * 1024;
/** Default in-memory byte cache shared by the demuxer and timeline preview. */
const DEFAULT_CACHE_BYTES = 64 * 1024 * 1024;
/** Maximum retry attempts for transient network errors (403 is never retried). */
const MAX_RETRIES = 6;

export interface BoundedSourceOptions {
	maxCacheSize?: number;
	fetchFn?: typeof fetch;
}

/** Parses total file size from `Content-Range: bytes a-b/total`. */
export function parseContentRangeTotal(header: string | null): number | null {
	if (!header) return null;
	const match = /\/(\d+)$/.exec(header.trim());
	if (!match?.[1]) return null;
	const total = Number(match[1]);
	return Number.isSafeInteger(total) && total >= 0 ? total : null;
}

function isAbortError(error: unknown): boolean {
	return error instanceof DOMException
		? error.name === 'AbortError'
		: typeof error === 'object' && error !== null && (error as { name?: string }).name === 'AbortError';
}

async function sleep(ms: number, signal: AbortSignal): Promise<void> {
	if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => {
			signal.removeEventListener('abort', onAbort);
			resolve();
		}, ms);
		const onAbort = () => {
			clearTimeout(timer);
			reject(new DOMException('Aborted', 'AbortError'));
		};
		signal.addEventListener('abort', onAbort, { once: true });
	});
}

async function fetchRange(
	fetchFn: typeof fetch,
	url: string,
	start: number,
	end: number,
	signal: AbortSignal,
): Promise<Response> {
	let attempts = 0;
	for (;;) {
		try {
			// oxlint-disable-next-line no-await-in-loop
			const response = await fetchFn(url, { headers: { Range: `bytes=${start}-${end - 1}` }, signal });
			if (response.status === 403 || response.status === 404 || response.status === 416) {
				void response.body?.cancel().catch(() => undefined);
				throw new Error(`HTTP ${response.status} fetching media range`);
			}
			if (!response.ok) {
				void response.body?.cancel().catch(() => undefined);
				throw new Error(`HTTP ${response.status} fetching media range`);
			}
			return response;
		} catch (error) {
			if (signal.aborted || isAbortError(error)) throw error;
			if (String(error).includes('403') || String(error).includes('404') || String(error).includes('416')) {
				throw error;
			}
			if (attempts >= MAX_RETRIES) throw error;
			const delayMs = Math.min(8000, 500 * 2 ** attempts);
			attempts += 1;
			// oxlint-disable-next-line no-await-in-loop
			await sleep(delayMs, signal);
		}
	}
}

/**
 * Bounded HTTP Range source for Mediabunny.
 *
 * Unlike `UrlSource`, every request carries an explicit end byte (`Range: bytes=a-b`), so the
 * server never pushes megabytes of unwanted data into TCP/router buffers before an abort arrives.
 * It also coalesces the opening head probe (`ftyp`/`moov` + exact size) and tail probe
 * (`mfro` + `mfra` seek index) to minimize round-trips on slow or high-latency connections.
 */
export function createBoundedSource(url: string, options: BoundedSourceOptions = {}): CustomSource {
	const fetchFn = options.fetchFn ?? fetch;
	const active = new Set<AbortController>();
	let disposed = false;
	let fileSize: number | null = null;
	let head: Uint8Array | null = null;
	let tail: { start: number; bytes: Uint8Array } | null = null;

	const track = () => {
		const controller = new AbortController();
		if (disposed) controller.abort();
		active.add(controller);
		return {
			controller,
			release: () => {
				active.delete(controller);
			},
		};
	};

	const readExact = async (start: number, end: number, signal: AbortSignal): Promise<Uint8Array> => {
		const response = await fetchRange(fetchFn, url, start, end, signal);
		const buffer = new Uint8Array(await response.arrayBuffer());
		if (response.status === 200) {
			return buffer.subarray(start, end);
		}
		return buffer;
	};

	return new CustomSource({
		maxCacheSize: options.maxCacheSize ?? DEFAULT_CACHE_BYTES,
		prefetchProfile: 'network',
		getSize: async () => {
			if (fileSize !== null) return fileSize;
			const { controller, release } = track();
			try {
				const response = await fetchRange(fetchFn, url, 0, HEAD_BYTES, controller.signal);
				const total =
					parseContentRangeTotal(response.headers.get('Content-Range')) ??
					(() => {
						const len = response.headers.get('Content-Length');
						return len !== null ? Number(len) : null;
					})();
				const bytes = new Uint8Array(await response.arrayBuffer());
				head = bytes;
				fileSize = total !== null && Number.isFinite(total) ? total : bytes.length;
				return fileSize;
			} finally {
				release();
			}
		},
		read: (start, end): Uint8Array | ReadableStream<Uint8Array> | Promise<Uint8Array> => {
			// Serve from the opening head buffer when fully covered.
			if (head && end <= head.length) {
				return head.subarray(start, end);
			}
			// Serve from the coalesced tail buffer (`mfro` + `mfra`) when fully covered.
			if (tail && start >= tail.start && end <= tail.start + tail.bytes.length) {
				return tail.bytes.subarray(start - tail.start, end - tail.start);
			}
			// First read touching the end of the file (`mfro`): fetch the last TAIL_BYTES in one
			// bounded request so the subsequent `mfra` read hits memory with zero extra round-trips.
			if (fileSize !== null && end === fileSize && end - start < TAIL_BYTES && !tail) {
				const tailStart = Math.max(0, fileSize - TAIL_BYTES);
				const { controller, release } = track();
				return readExact(tailStart, fileSize, controller.signal)
					.then((bytes) => {
						tail = { start: tailStart, bytes };
						return bytes.subarray(start - tailStart, end - tailStart);
					})
					.finally(release);
			}

			// Stream larger ranges in bounded slices (<= MAX_RANGE_BYTES) so bytes reach the
			// demuxer progressively and cancelling a seek never leaves megabytes in flight.
			let pos = start;
			let currentController: AbortController | null = null;
			let currentReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
			let cancelled = false;

			return new ReadableStream<Uint8Array>({
				async pull(streamController) {
					// Emit any leading bytes already cached in `head` immediately.
					if (head && pos < head.length) {
						const sliceEnd = Math.min(end, head.length);
						streamController.enqueue(head.subarray(pos, sliceEnd));
						pos = sliceEnd;
						if (pos >= end) streamController.close();
						return;
					}

					while (pos < end && !cancelled) {
						if (!currentReader) {
							const sliceEnd = Math.min(end, pos + MAX_RANGE_BYTES);
							const { controller, release } = track();
							currentController = controller;
							try {
								// oxlint-disable-next-line no-await-in-loop
								const response = await fetchRange(fetchFn, url, pos, sliceEnd, controller.signal);
								if (cancelled) {
									void response.body?.cancel().catch(() => undefined);
									release();
									return;
								}
								if (!response.body) {
									// oxlint-disable-next-line no-await-in-loop
									const bytes = new Uint8Array(await response.arrayBuffer());
									release();
									currentController = null;
									const chunk = response.status === 200 ? bytes.subarray(pos, sliceEnd) : bytes;
									if (chunk.length > 0) {
										pos += chunk.length;
										streamController.enqueue(chunk);
									}
									if (pos >= end) streamController.close();
									return;
								}
								currentReader = response.body.getReader();
							} catch (error) {
								release();
								currentController = null;
								throw error;
							}
						}

						// oxlint-disable-next-line no-await-in-loop
						const { done, value } = await currentReader.read();
						if (done) {
							currentReader.releaseLock();
							currentReader = null;
							if (currentController) {
								active.delete(currentController);
								currentController = null;
							}
							continue;
						}
						if (value.length > 0) {
							const remaining = end - pos;
							const chunk = value.length > remaining ? value.subarray(0, remaining) : value;
							pos += chunk.length;
							streamController.enqueue(chunk);
							if (pos >= end) {
								void currentReader.cancel().catch(() => undefined);
								currentReader.releaseLock();
								currentReader = null;
								if (currentController) {
									active.delete(currentController);
									currentController = null;
								}
								streamController.close();
							}
							return;
						}
					}
					if (pos >= end && !cancelled) streamController.close();
				},
				cancel() {
					cancelled = true;
					currentController?.abort();
					if (currentController) active.delete(currentController);
					currentController = null;
					void currentReader?.cancel().catch(() => undefined);
					currentReader = null;
				},
			});
		},
		dispose: () => {
			disposed = true;
			for (const controller of active) controller.abort();
			active.clear();
			head = null;
			tail = null;
		},
	});
}
