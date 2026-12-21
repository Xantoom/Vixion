import type { ChatLine } from '@/lib/api';

/** Bots found on many channels: their messages answer commands or repeat announcements. */
const BOTS = new Set([
	'nightbot',
	'streamelements',
	'streamlabs',
	'moobot',
	'fossabot',
	'wizebot',
	'sery_bot',
	'soundalerts',
	'streamlootsbot',
	'kofistreambot',
	'botisimo',
	'phantombot',
	'deepbot',
	'coebot',
	'supibot',
	'potatbotat',
	'pokemoncommunitygame',
	'own3d',
	'blerp',
	'streamstickers',
	'tangiabot',
	'frostytoolsdotcom',
]);

export interface ChatFilter {
	bots: boolean;
	commands: boolean;
	/** Accounts chosen one by one, by login or shown name. */
	people: string[];
}

/** Tells the messages the viewer chose not to read. Notices (subscriptions, raids) always stay. */
export function chatFilter({ bots, commands, people }: ChatFilter): (line: ChatLine) => boolean {
	const chosen = new Set(people.map((name) => name.replace(/^@/, '').toLowerCase()));
	return (line) => {
		if (line.k !== 'm' && line.k !== 'a') return false;
		const login = line.u?.toLowerCase() ?? '';
		return (
			(bots && BOTS.has(login)) ||
			(commands && /^![\p{L}\d]/u.test(line.m ?? '')) ||
			chosen.has(login) ||
			chosen.has(line.n?.toLowerCase() ?? '')
		);
	};
}
