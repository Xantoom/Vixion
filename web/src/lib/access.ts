import type { Me, Permission, User, Role } from './api';

export function within(me: Me, permissions: Permission[]) {
	return me.admin || permissions.every((p) => me.permissions.includes(p));
}

export function assignable(me: Me, role: Role) {
	return me.admin || (role.builtin !== 'admin' && within(me, role.permissions));
}

export function affected(accounts: User[], role: Role, granted: Set<Permission>, permissions: Permission[]) {
	return accounts.filter(
		(user) =>
			user.role_id === role.id &&
			permissions.some((p) => (user.overrides[p] ?? granted.has(p)) !== user.permissions.includes(p)),
	);
}

export function changes(initial: User['overrides'], next: User['overrides'], known: Permission[]) {
	const patch: Partial<Record<Permission, boolean | null>> = {};
	for (const p of known) if (initial[p] !== next[p]) patch[p] = next[p] ?? null;
	return patch;
}
