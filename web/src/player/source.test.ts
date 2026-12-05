import { describe, expect, test } from 'bun:test';
import { createBoundedSource, parseContentRangeTotal } from './source';

interface InternalSource {
	getSize(): Promise<number>;
	_read(
		start: number,
		end: number,
		min: number,
		max: number,
	): Promise<{ bytes: Uint8Array; offset: number } | null> | { bytes: Uint8Array; offset: number } | null;
	_dispose(): void;
}

function mockFileFetch(file: Uint8Array) {
	const ranges: string[] = [];
	const fetchFn = (async (_input: string | URL | Request, init?: RequestInit) => {
		await Promise.resolve();
		const headers = new Headers(init?.headers);
		const range = headers.get('Range') ?? '';
		ranges.push(range);
		const match = /^bytes=(\d+)-(\d+)$/.exec(range);
		if (!match) return new Response(null, { status: 400 });
		const start = Number(match[1]);
		const end = Math.min(Number(match[2]), file.length - 1);
		const slice = file.slice(start, end + 1);
		return new Response(slice, {
			status: 206,
			headers: {
				'Content-Range': `bytes ${start}-${end}/${file.length}`,
				'Content-Length': String(slice.length),
			},
		});
	}) as typeof fetch;
	return { fetchFn, ranges };
}

describe('parseContentRangeTotal', () => {
	test('extracts total length from valid Content-Range headers', () => {
		expect(parseContentRangeTotal('bytes 0-65535/10485760')).toBe(10_485_760);
		expect(parseContentRangeTotal('bytes */42')).toBe(42);
		expect(parseContentRangeTotal(null)).toBeNull();
		expect(parseContentRangeTotal('bytes 0-10/*')).toBeNull();
	});
});

describe('createBoundedSource', () => {
	test('sends strictly bounded ranges and coalesces head and tail metadata reads', async () => {
		const file = new Uint8Array(2 * 1024 * 1024);
		for (let i = 0; i < file.length; i++) file[i] = i & 0xff;
		const { fetchFn, ranges } = mockFileFetch(file);
		const source = createBoundedSource('https://media.example/test.mp4', { fetchFn }) as unknown as InternalSource;

		expect(await source.getSize()).toBe(file.length);
		expect(ranges).toEqual(['bytes=0-524287']);

		// Reading the last 4 bytes (`mfro`) coalesces the last 512 KiB so reading `mfra` right
		// before it makes zero extra HTTP requests.
		const last4 = await source._read(file.length - 4, file.length, 0, file.length);
		expect(last4?.bytes.subarray(file.length - 4 - last4.offset, file.length - last4.offset)).toEqual(
			file.subarray(file.length - 4),
		);
		expect(ranges.length).toBe(2);
		expect(ranges[1]).toBe(`bytes=${file.length - 512 * 1024}-${file.length - 1}`);

		// Reading 200 KiB before the end hits the coalesced tail buffer: still only 2 requests.
		const mfra = await source._read(file.length - 200 * 1024, file.length - 4, 0, file.length);
		expect(mfra).not.toBeNull();
		expect(ranges.length).toBe(2);

		// Every request carried an explicit end byte (no open-ended `bytes=X-`).
		for (const range of ranges) expect(range).toMatch(/^bytes=\d+-\d+$/);
		source._dispose();
	});
});
