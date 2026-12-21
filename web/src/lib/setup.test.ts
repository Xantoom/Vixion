import { expect, test } from 'bun:test';
import { setupIssue } from './setup';

test('setup accepts a pasted code, a Unicode username and an exact confirmation', () => {
	expect(setupIssue(' ab23-cd45\n', ' Zoé_2 ', 'password', 'password')).toBeNull();
	expect(setupIssue('ab23cd45', 'Zoé', 'password', 'Password')).toBe('mismatch');
	expect(setupIssue('abcd', 'Zoé', 'password', 'password')).toBe('code');
	expect(setupIssue('ab23cd45', 'two names', 'password', 'password')).toBe('username');
});
test('password minimum counts code points, maximum counts UTF-8 bytes', () => {
	for (const [length, expected] of [
		[7, 'weak_password'],
		[8, null],
		[64, null],
		[65, 'long_password'],
	] as const) {
		const value = '🌅'.repeat(length);
		expect(setupIssue('AB23-CD45', 'Zoé', value, value)).toBe(expected);
	}
});

test('account names follow the server character limit after trimming', () => {
	for (const n of [1, 2, 32, 33]) {
		const issue = setupIssue('AB23-CD45', ' ' + '𐐀'.repeat(n) + ' ', 'password', 'password');
		expect(issue).toBe(n === 1 || n === 33 ? 'username' : null);
	}
});
