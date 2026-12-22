import type { Streamer } from './api';
import { compareNames } from './format';

export const orders = ['name', 'live', 'last'] as const;
export type Order = (typeof orders)[number];

/** What the home page shows, kept in its address: coming back from a streamer finds the same list. */
export interface Shown {
	/** Only those on air. */
	live?: true;
	/** Only one side of the monitoring. */
	monitored?: boolean;
	sort?: Exclude<Order, 'name'>;
}

export function parseShown(search: Record<string, unknown>): Shown {
	const sort = orders.find((value) => value === search.sort);
	return {
		...(search.live === true ? { live: true } : {}),
		...(typeof search.monitored === 'boolean' ? { monitored: search.monitored } : {}),
		...(sort && sort !== 'name' ? { sort } : {}),
	};
}

/** Letters and digits alone, accents aside: « mister mv » finds « MisterMV ». */
const plain = (text: string) =>
	text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[^\p{L}\p{N}]/gu, '');

type Listed = Pick<Streamer, 'login' | 'display_name' | 'monitored' | 'live' | 'recording' | 'last_stream_at'>;

const byName = (a: Listed, b: Listed) => compareNames(a.display_name, b.display_name);
/** Recorded, then on air, then the others. */
const presence = ({ live, recording }: Listed) => (recording ? 2 : live ? 1 : 0);
/** On air is as recent as it gets. */
const latest = ({ live, last_stream_at }: Listed) => (live ? Number.MAX_SAFE_INTEGER : (last_stream_at ?? 0));

const compare: Record<Order, (a: Listed, b: Listed) => number> = {
	name: byName,
	live: (a, b) => presence(b) - presence(a) || byName(a, b),
	last: (a, b) => latest(b) - latest(a) || byName(a, b),
};

/** The streamers to show, in order. */
export function arrange<T extends Listed>(streamers: readonly T[], shown: Shown, text = ''): T[] {
	const needle = plain(text);
	return streamers
		.filter(
			(s) =>
				(!shown.live || s.live !== null) &&
				(shown.monitored === undefined || s.monitored === shown.monitored) &&
				(plain(s.display_name).includes(needle) || plain(s.login).includes(needle)),
		)
		.toSorted(compare[shown.sort ?? 'name']);
}
