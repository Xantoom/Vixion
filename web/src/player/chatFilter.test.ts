import { expect, test } from 'bun:test';
import type { ChatLine } from '@/lib/api';
import { chatFilter } from './chatFilter';

const said = (u: string, m: string, k: ChatLine['k'] = 'm'): ChatLine => ({ o: 0, t: 0, k, u, n: u, m });

test('hides bots, commands and chosen accounts, never notices', () => {
	const none = chatFilter({ bots: false, commands: false, people: [] });
	expect(none(said('nightbot', '!uptime'))).toBe(false);
	const all = chatFilter({ bots: true, commands: true, people: ['@Someone'] });
	expect(all(said('nightbot', 'hello'))).toBe(true);
	expect(all(said('viewer', '!uptime'))).toBe(true);
	expect(all(said('viewer', '!!! wow'))).toBe(false);
	expect(all(said('someone', 'hi'))).toBe(true);
	expect(all(said('someone', '', 'n'))).toBe(false);
});
