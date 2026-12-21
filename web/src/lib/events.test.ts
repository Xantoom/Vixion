import { expect, test } from 'bun:test';
import type { Alert, LogEntry } from './api';
import { blank, channel, defaults, notify, predicate } from './events';

const now = 1_800_000;
const line: LogEntry = {
	id: 1,
	at: now - 60000,
	level: 'warn',
	message: 'Segment lost',
	fields: 'sequence=10 login="Aster"',
	target: 'vixion::recorder',
};
const incident: Alert = {
	id: 3,
	created_at: now - 60001,
	level: 'warning',
	kind: 'write:aster',
	message: 'Recording failed: no space',
	resolved: false,
};

test('source and type are specific to their own feed, channel and severity apply to both', () => {
	const match = predicate({ ...blank, level: 'warn', kind: 'write', login: 'aster', source: line.target }, now);
	expect(match(line)).toBe(true);
	expect(match(incident)).toBe(true);
	expect(match({ ...incident, kind: 'crash:aster' })).toBe(false);
	expect(match({ ...line, target: 'other' })).toBe(false);
	expect(match({ ...line, level: 'error' })).toBe(false);
	expect(match({ ...line, fields: 'login=aster_2' })).toBe(false);
	expect(channel({ ...incident, kind: 'disk_full', message: 'Recording of Aster stopped' })).toBe('aster');
});

test('search combines terms across fields and translated text without interpreting patterns', () => {
	expect(predicate({ ...blank, search: ' ASTER  lost recorder ' }, now)(line)).toBe(true);
	expect(predicate({ ...blank, search: 'échec space' }, now)(incident, 'Échec')).toBe(true);
	expect(predicate({ ...blank, search: '[.*' }, now)(line)).toBe(false);
	const recent = predicate({ ...blank, minutes: 1, level: 'issues' }, now);
	expect(recent(line)).toBe(true);
	expect(recent(incident)).toBe(false);
	expect(recent({ ...line, level: 'error' })).toBe(true);
	expect(recent({ ...line, level: 'info' })).toBe(false);
});

test('personal notifications respect threshold and snooze boundaries', () => {
	const error = { ...incident, level: 'error' as const };
	expect(notify(incident, defaults, now)).toBe(true);
	expect(notify(incident, { ...defaults, level: 'error' }, now)).toBe(false);
	expect(notify(error, { ...defaults, level: 'error' }, now)).toBe(true);
	expect(notify(error, { ...defaults, level: 'off' }, now)).toBe(false);
	expect(notify(error, { ...defaults, until: now + 1 }, now)).toBe(false);
	expect(notify(error, { ...defaults, until: now }, now)).toBe(true);
});
