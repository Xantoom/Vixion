import { expect, test } from 'bun:test';
import { forgetProgress, resumeAt, saveProgress, watched } from './progress';

const recording = { id: 42, duration_ms: 100_000, position_ms: null };

test('a saved account position takes precedence over an older browser position', () => {
	saveProgress(recording.id, 30, 100);
	expect(resumeAt(recording)).toBe(30);
	expect(resumeAt({ ...recording, position_ms: 45_000 })).toBe(45);
	expect(watched({ ...recording, position_ms: 45_000 })).toBe(0.45);
	expect(resumeAt({ ...recording, position_ms: 0 })).toBe(0);
	forgetProgress([recording.id]);
	expect(watched(recording)).toBeNull();
});

test('resume boundaries match the server library', () => {
	for (const [position_ms, seconds] of [
		[9999, 0],
		[10000, 10],
		[80000, 80],
		[80001, 0],
		[100000, 0],
	] as const) {
		expect(resumeAt({ ...recording, position_ms })).toBe(seconds);
	}
	expect(watched({ ...recording, position_ms: 100_000 })).toBe(1);
});

test('unsent progress survives a failed write until another device changes the position', () => {
	const stream = { ...recording, position_ms: 20_000 };
	saveProgress(stream.id, 31, 100, stream.position_ms);
	expect(resumeAt(stream)).toBe(31);
	expect(resumeAt({ ...stream, position_ms: 50_000 })).toBe(50);
	forgetProgress([stream.id]);
});
