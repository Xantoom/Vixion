import { expect, test } from 'bun:test';
import { shortTitle, titleParts } from './streamTitle';

test('titles lose what is addressed to the chat', () => {
	for (const [raw, short] of [
		['🎁2x *NEW* SANTABABY+TOKEN !DROPS🎁GET A TANK', '2x *NEW* SANTABABY+TOKEN GET A TANK'],
		['Royal Rumble avec @inoxtag , @michou , !nord', 'Royal Rumble avec @inoxtag, @michou'],
		['[720/730] HITTING 700 ELO -> GAME DAY', '[720/730] HITTING 700 ELO → GAME DAY'],
		['Ranked | !prime | #ad', 'Ranked'],
		['RP - épisode 4', 'RP - épisode 4'],
		['We are #1 in 2026', 'We are #1 in 2026'],
	] as const) {
		expect(shortTitle(raw)).toBe(short);
	}
});

test('a long title keeps its first sections, a short first section never stands alone', () => {
	const tail = 'a very long second section that says many more things about the day';
	expect(shortTitle(`Trying the new boss | ${tail}`)).toBe('Trying the new boss');
	expect(shortTitle(`LIVE | ${tail}`)).toBe(`LIVE | ${tail}`);
});

test('a title made only of commands is kept as it is', () => {
	expect(shortTitle(' !prime ')).toBe('!prime');
});

test('mentions become channels, addresses do not', () => {
	expect(
		titleParts('Avec @Michou, @itachi_ !').map(({ text, login }) => (login ? { text, login } : { text })),
	).toEqual([
		{ text: 'Avec ' },
		{ text: '@Michou', login: 'michou' },
		{ text: ', ' },
		{ text: '@itachi_', login: 'itachi_' },
		{ text: ' !' },
	]);
	expect(titleParts('me@example.com @me')).toEqual([{ at: 0, text: 'me@example.com @me' }]);
});
