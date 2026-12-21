import { afterEach, expect, test } from 'bun:test';
import { reach } from './playbackCheck';

const real = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = real;
});
const answer = (body: string, status = 200) => {
	globalThis.fetch = (async () => Promise.resolve(new Response(body, { status }))) as unknown as typeof fetch;
};

test('tells a video port that answers from one that does not', async () => {
	answer('vixion');
	expect(await reach('https://media.example', 'https:')).toBe('ok');
	expect(await reach('http://10.0.0.2:6481', 'http:')).toBe('ok');
	expect(await reach('http://10.0.0.2:6481', 'https:')).toBe('mixed');
	// Something else listens there: a router's page, a proxy.
	answer('<html>');
	expect(await reach('https://media.example', 'https:')).toBe('blocked');
	globalThis.fetch = (async () => Promise.reject(new TypeError('failed'))) as unknown as typeof fetch;
	expect(await reach('https://media.example', 'https:')).toBe('blocked');
});
