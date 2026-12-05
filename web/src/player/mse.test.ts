import { describe, expect, test } from 'bun:test';
import { decodePlaybackIndex, fragmentIndexAt, mediaParam, nextFragmentBatch } from './mse';

describe('mediaParam', () => {
	test('appends query parameters cleanly', () => {
		expect(mediaParam('https://m.example/v.mp4', 'index=1')).toBe('https://m.example/v.mp4?index=1');
		expect(mediaParam('https://m.example/v.mp4?a=1', 'frame=42')).toBe('https://m.example/v.mp4?a=1&frame=42');
	});
});

describe('fragmentIndexAt', () => {
	const fragments: [number, number, number][] = [
		[0, 1000, 500],
		[2000, 1500, 500],
		[4000, 2000, 500],
		[6000, 2500, 500],
	];

	test('finds the fragment covering any timestamp', () => {
		expect(fragmentIndexAt(fragments, 0)).toBe(0);
		expect(fragmentIndexAt(fragments, 1.9)).toBe(0);
		expect(fragmentIndexAt(fragments, 2.0)).toBe(1);
		expect(fragmentIndexAt(fragments, 5.5)).toBe(2);
		expect(fragmentIndexAt(fragments, 99)).toBe(3);
		expect(fragmentIndexAt([], 1)).toBe(-1);
	});
});

describe('decodePlaybackIndex', () => {
	test('reconstructs cumulative timestamps, offsets and non-contiguous jumps', () => {
		const decoded = decodePlaybackIndex({
			init_end: 1000,
			duration_ms: 6000,
			mime: 'video/mp4; codecs="avc1.64002a"',
			dt: [0, 2000, 2000],
			len: [500, 600, 700],
			jumps: [[2, 5000]],
		});
		expect(decoded.fragments).toEqual([
			[0, 1000, 500],
			[2000, 1500, 600],
			[4000, 5000, 700],
		]);
	});
});

describe('nextFragmentBatch', () => {
	const fragments: [number, number, number][] = [
		[0, 1000, 1_000_000],
		[2000, 1_001_000, 1_000_000],
		[4000, 2_001_000, 1_000_000],
		[6000, 3_001_000, 1_000_000],
		[8000, 4_001_000, 1_000_000],
	];

	test('fetches only one fragment in fastStart mode', () => {
		expect(nextFragmentBatch(fragments, 1, { fastStart: true, maxBytes: 3_000_000, maxSeconds: 8 })).toEqual({
			startIndex: 1,
			endIndex: 1,
			byteStart: 1_001_000,
			byteEnd: 2_001_000,
		});
	});

	test('coalesces contiguous fragments up to maxBytes', () => {
		expect(nextFragmentBatch(fragments, 0, { fastStart: false, maxBytes: 3_000_000, maxSeconds: 8 })).toEqual({
			startIndex: 0,
			endIndex: 2,
			byteStart: 1000,
			byteEnd: 3_001_000,
		});
	});

	test('stops coalescing at non-contiguous offsets', () => {
		const gapped: [number, number, number][] = [
			[0, 1000, 500],
			[2000, 2000, 500],
		];
		expect(nextFragmentBatch(gapped, 0, { fastStart: false, maxBytes: 3_000_000, maxSeconds: 8 })).toEqual({
			startIndex: 0,
			endIndex: 0,
			byteStart: 1000,
			byteEnd: 1500,
		});
	});
});
