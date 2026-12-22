import { expect, test } from 'bun:test';
import type { Streamer } from './api';
import { arrange, parseShown } from './streamerList';

const live = { title: 'Hello', game: null, game_art_url: null, viewers: 1, since: 1 };
const recording = {} as NonNullable<Streamer['recording']>;
const streamer = (login: string, more: Partial<Streamer> = {}) =>
	({
		login,
		display_name: login,
		monitored: true,
		live: null,
		recording: null,
		last_stream_at: null,
		...more,
	}) as Streamer;
const all = [
	streamer('zerator', { live, recording }),
	streamer('Étoiles', { last_stream_at: 5 }),
	streamer('couriway', { live, monitored: false }),
	streamer('MisterMV', { last_stream_at: 9 }),
];
const names = (...args: Parameters<typeof arrange>) => arrange(...args).map((s) => s.login);

test('by name first, accents aside', () => {
	expect(names(all, {})).toEqual(['couriway', 'Étoiles', 'MisterMV', 'zerator']);
});

test('the other orders fall back on the name', () => {
	expect(names(all, { sort: 'live' })).toEqual(['zerator', 'couriway', 'Étoiles', 'MisterMV']);
	expect(names(all, { sort: 'last' })).toEqual(['couriway', 'zerator', 'MisterMV', 'Étoiles']);
});

test('the filters combine with the name typed', () => {
	expect(names(all, { live: true, monitored: false })).toEqual(['couriway']);
	expect(names(all, { monitored: true }, 'mister mv')).toEqual(['MisterMV']);
	expect(names(all, {}, 'etoi')).toEqual(['Étoiles']);
	expect(names(all, { monitored: false }, 'zera')).toEqual([]);
});

test('the address keeps only what differs from the usual list', () => {
	expect(parseShown({ live: true, monitored: false, sort: 'last', other: 1 })).toEqual({
		live: true,
		monitored: false,
		sort: 'last',
	});
	expect(parseShown({ live: 'yes', monitored: 'no', sort: 'name' })).toEqual({});
});
