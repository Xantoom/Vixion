import { test, expect } from 'bun:test';
import { affected, assignable, changes } from './access';
import type { User, Role, Me } from './api';

const role: Role = { id: 2, builtin: 'user', name: 'user', users: 2, permissions: ['streams.view'] };
const member: User = {
	id: 3,
	username: 'Aster',
	role_id: 2,
	disabled: false,
	created_at: 0,
	last_login_at: null,
	permissions: ['streams.view'],
	overrides: {},
};
test('impact counts only members whose effective access changes', () => {
	const users: User[] = [
		member,
		{ ...member, id: 4, overrides: { 'audit.view': false } },
		{ ...member, id: 5, role_id: 3 },
	];
	expect(affected(users, role, new Set(['streams.view', 'audit.view']), ['streams.view', 'audit.view'])).toEqual([
		member,
	]);
});
test('a pinned grant remains pinned until explicitly reset', () => {
	expect(
		changes({ 'streams.view': true }, { 'streams.view': true, 'audit.view': false }, [
			'streams.view',
			'audit.view',
		]),
	).toEqual({ 'audit.view': false });
	expect(changes({ 'audit.view': false }, {}, ['audit.view'])).toEqual({ 'audit.view': null });
});
test('delegated managers can only assign roles in scope', () => {
	const me: Me = {
		id: 1,
		username: 'a',
		admin: false,
		role_id: 3,
		role: 'staff',
		locale: null,
		permissions: ['users.manage', 'streams.view'],
		version: '1',
	};
	expect(assignable(me, role)).toBe(true);
	expect(assignable(me, { ...role, builtin: 'admin' })).toBe(false);
	expect(assignable(me, { ...role, permissions: ['sessions.manage'] })).toBe(false);
});
