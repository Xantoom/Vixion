import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Lock, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import {
	Button,
	Dialog,
	Field,
	PasswordInput,
	Select,
	SettingRow,
	Settings,
	Switch,
	TextField,
	useConfirm,
} from 'xantoom-design/react';
import { useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { type Permission, type Role, type User, api } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { useCan, useMe } from '@/lib/session';
import { Avatar } from '@/ui/Avatar';
import { DialogActions } from '@/ui/DialogActions';
import { ListSection } from '@/ui/ListSection';
import { PageLoading } from '@/ui/Spinner';
import { toast } from '@/ui/Toasts';
import { NotFound } from './NotFound';

interface RolesResponse {
	roles: Role[];
	permissions: Permission[];
}

/** Permissions by what they are about, in the order they are shown. */
const GROUPS: { key: 'recordings' | 'channels' | 'admin'; permissions: Permission[] }[] = [
	{ key: 'recordings', permissions: ['streams.view', 'streams.download', 'streams.keep', 'streams.delete'] },
	{ key: 'channels', permissions: ['streamers.manage'] },
	{ key: 'admin', permissions: ['stats.view', 'logs.view', 'users.manage', 'settings.manage'] },
];

/** The groups, keeping only the permissions the server knows, and any it knows that no group has. */
function grouped(known: Permission[]) {
	const listed = new Set(GROUPS.flatMap((group) => group.permissions));
	const groups = GROUPS.map((group) => ({
		...group,
		permissions: group.permissions.filter((permission) => known.includes(permission)),
	}));
	groups.at(-1)?.permissions.push(...known.filter((permission) => !listed.has(permission)));
	return groups.filter((group) => group.permissions.length > 0);
}

function useRoleName() {
	const t = useT();
	return (role: Role | undefined) =>
		role ? (role.builtin ? (t.users.roleNames[role.builtin] ?? role.name) : role.name) : '';
}

/** A titled list, in the card every administration page uses: an add button in its header. */
function Section({
	title,
	count,
	add,
	onAdd,
	children,
}: {
	title: string;
	count: number;
	add: string;
	onAdd: () => void;
	children: ReactNode;
}) {
	const t = useT();
	return (
		<ListSection
			title={title}
			count={count}
			actions={
				<Button size="sm" aria-label={add} onClick={onAdd}>
					<Plus size={15} />
					{t.common.add}
				</Button>
			}
		>
			<ul className="divide-line divide-y">{children}</ul>
		</ListSection>
	);
}

/** A list row: what it is on the left, one short fact on the right, and the whole row opens it. */
function Row({ onClick, children, aside }: { onClick?: () => void; children: ReactNode; aside: ReactNode }) {
	const inner = 'flex min-h-16 w-full items-center gap-3.5 px-6 py-3 text-start';
	const content = (
		<>
			{children}
			<span className="text-sm text-fg-faint ms-auto flex flex-none items-center gap-1.5 ps-2">{aside}</span>
		</>
	);
	if (!onClick) return <li className={inner}>{content}</li>;
	return (
		<li>
			<button
				type="button"
				onClick={onClick}
				className={`${inner} hover:bg-raised focus-visible:bg-raised transition-colors duration-100 outline-none`}
			>
				{content}
				<ChevronRight size={18} className="text-fg-faint -me-1 flex-none" />
			</button>
		</li>
	);
}

export function UsersPage() {
	const t = useT();
	const can = useCan('users.manage');
	const me = useMe();
	const users = useQuery({ queryKey: ['users'], queryFn: async () => api.get<User[]>('/users'), enabled: can });
	const roles = useQuery({
		queryKey: ['roles'],
		queryFn: async () => api.get<RolesResponse>('/roles'),
		enabled: can,
	});
	const roleName = useRoleName();
	const [editing, setEditing] = useState<User | 'new' | null>(null);
	const [roleEditing, setRoleEditing] = useState<Role | 'new' | null>(null);
	const client = useQueryClient();
	const refresh = async () =>
		Promise.all([
			client.invalidateQueries({ queryKey: ['users'] }),
			client.invalidateQueries({ queryKey: ['roles'] }),
		]);

	if (!can) return <NotFound forbidden />;
	if (users.isPending || roles.isPending) return <PageLoading />;
	if (users.error || roles.error) return <p className="text-danger p-6">{(users.error ?? roles.error)?.message}</p>;

	const roleById = new Map(roles.data.roles.map((role) => [role.id, role]));

	return (
		<div className="flex flex-col gap-8">
			<Section
				title={t.users.accounts}
				count={users.data.length}
				add={t.users.add}
				onAdd={() => {
					setEditing('new');
				}}
			>
				{users.data.map((user) => (
					<Row
						key={user.id}
						onClick={() => {
							setEditing(user);
						}}
						aside={user.disabled ? t.users.disabled : roleName(roleById.get(user.role_id))}
					>
						<span className={`flex-none ${user.disabled ? 'opacity-40 grayscale' : ''}`}>
							<Avatar src={null} name={user.username} size={32} />
						</span>
						<span
							className={`text-sm min-w-0 truncate font-medium ${user.disabled ? 'text-fg-faint' : ''}`}
						>
							{user.username}
							{user.id === me.id ? (
								<span className="text-fg-faint font-regular"> · {t.users.you}</span>
							) : null}
						</span>
					</Row>
				))}
			</Section>

			<Section
				title={t.users.roles}
				count={roles.data.roles.length}
				add={t.users.addRole}
				onAdd={() => {
					setRoleEditing('new');
				}}
			>
				{roles.data.roles.map((role) => {
					const admin = role.builtin === 'admin';
					return (
						<Row
							key={role.id}
							onClick={
								admin
									? undefined
									: () => {
											setRoleEditing(role);
										}
							}
							aside={
								admin ? (
									<>
										{t.users.adminRole}
										<Lock size={15} aria-hidden />
									</>
								) : (
									t.users.rights(role.permissions.length)
								)
							}
						>
							<span className="text-sm min-w-0 truncate font-medium">{roleName(role)}</span>
						</Row>
					);
				})}
			</Section>

			{editing ? (
				<UserDialog
					user={editing === 'new' ? null : editing}
					roles={roles.data}
					onClose={() => {
						setEditing(null);
					}}
					onSaved={refresh}
				/>
			) : null}
			{roleEditing ? (
				<RoleDialog
					role={roleEditing === 'new' ? null : roleEditing}
					permissions={roles.data.permissions}
					onClose={() => {
						setRoleEditing(null);
					}}
					onSaved={refresh}
				/>
			) : null}
		</div>
	);
}

/** A permission's switch; `changed` marks one that differs from the role. */
function PermissionSwitch({
	permission,
	checked,
	onChange,
	changed = false,
}: {
	permission: Permission;
	checked: boolean;
	onChange: (checked: boolean) => void;
	changed?: boolean;
}) {
	const t = useT();
	return (
		<SettingRow
			label={
				<span className="inline-flex items-center gap-2">
					{t.users.perm[permission] ?? permission}
					{changed ? (
						<span className="bg-fill-2 size-1.5 flex-none rounded-full" data-tip={t.users.changed}>
							<span className="sr-only">{t.users.changed}</span>
						</span>
					) : null}
				</span>
			}
		>
			{(control) => <Switch {...control} checked={checked} onChange={onChange} />}
		</SettingRow>
	);
}

/** The permissions under their group's name; `item` draws each one. */
function PermissionList({ known, item }: { known: Permission[]; item: (permission: Permission) => ReactNode }) {
	const t = useT();
	return (
		<div className="flex flex-col gap-6">
			{grouped(known).map((group) => (
				<Settings key={group.key} title={t.users.groups[group.key]}>
					{group.permissions.map(item)}
				</Settings>
			))}
		</div>
	);
}

function UserDialog({
	user,
	roles,
	onClose,
	onSaved,
}: {
	user: User | null;
	roles: RolesResponse;
	onClose: () => void;
	onSaved: () => Promise<unknown>;
}) {
	const t = useT();
	const me = useMe();
	const roleName = useRoleName();
	const formId = useId();
	const fallbackRole = roles.roles.find((role) => role.builtin === 'user')?.id ?? roles.roles[0]?.id ?? 0;
	const [username, setUsername] = useState(user?.username ?? '');
	const [password, setPassword] = useState('');
	const [roleId, setRoleId] = useState(user?.role_id ?? fallbackRole);
	const [active, setActive] = useState(!(user?.disabled ?? false));
	const [overrides, setOverrides] = useState<Partial<Record<Permission, boolean>>>(user?.overrides ?? {});
	const { busy, error, run } = useAction();
	const [confirmDialog, ask] = useConfirm();
	const [open, setOpen] = useState(true);
	const close = () => {
		setOpen(false);
	};
	const self = user?.id === me.id;
	const pwLabels = { show: t.auth.showPassword, hide: t.auth.hidePassword };
	const role = roles.roles.find((entry) => entry.id === roleId);
	const fromRole = (permission: Permission) => role?.permissions.includes(permission) ?? false;
	// An exception the role already gives is no exception.
	const changed = (permission: Permission) => {
		const value = overrides[permission];
		return value !== undefined && value !== fromRole(permission);
	};
	const exceptions = roles.permissions.filter(changed).length;
	const edited =
		password !== '' ||
		username !== (user?.username ?? '') ||
		roleId !== (user?.role_id ?? fallbackRole) ||
		active === (user?.disabled ?? false) ||
		(user !== null && overrides !== user.overrides);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		await run(async () => {
			if (user) {
				const changes = {} as Record<Permission, boolean | null>;
				for (const permission of roles.permissions)
					changes[permission] = changed(permission) ? (overrides[permission] ?? null) : null;
				await api.patch(`/users/${user.id}`, {
					role_id: roleId,
					disabled: !active,
					overrides: changes,
					...(password ? { password } : {}),
				});
			} else {
				await api.post('/users', { username: username.trim(), password, role_id: roleId });
			}
			await onSaved();
			toast.ok(t.common.saved);
			close();
		});
	};

	const removeUser = async () => {
		if (!user) return;
		const ok = await ask({
			title: t.users.deleteTitle(user.username),
			description: t.users.deleteLead,
			icon: <Trash2 />,
			confirm: t.common.delete,
			cancel: t.common.cancel,
			tone: 'danger',
		});
		if (!ok) return;
		try {
			await api.delete(`/users/${user.id}`);
			await onSaved();
			close();
		} catch (caught) {
			toast.error(caught);
		}
	};

	// Last for someone who has an account: it is rarely what brings an administrator here.
	const passwordField = (
		<Field
			label={user ? t.users.newPassword : t.users.password}
			hint={user ? t.users.newPasswordHint : t.auth.passwordHint}
		>
			{(control) => (
				<PasswordInput
					{...control}
					labels={pwLabels}
					autoComplete="new-password"
					required={!user}
					minLength={8}
					value={password}
					onChange={(event) => {
						setPassword(event.target.value);
					}}
				/>
			)}
		</Field>
	);

	return (
		<Dialog
			open={open}
			onClose={onClose}
			// Edits are never lost to a click outside.
			closedby={edited ? 'closerequest' : 'any'}
			title={user ? user.username : t.users.add}
			description={
				user
					? user.last_login_at
						? t.users.lastLoginAt(formatRelative(user.last_login_at))
						: t.users.neverSignedIn
					: undefined
			}
			closeLabel={t.common.close}
			actions={
				<DialogActions
					formId={formId}
					busy={busy}
					creating={!user}
					onCancel={close}
					remove={user && !self ? { label: t.common.delete, onClick: () => void removeUser() } : undefined}
				/>
			}
		>
			<form id={formId} className="flex flex-col gap-6" onSubmit={(event) => void submit(event)}>
				{user ? null : (
					<TextField
						label={t.users.username}
						required
						autoComplete="off"
						autoCapitalize="none"
						value={username}
						onChange={(event) => {
							setUsername(event.target.value);
						}}
					/>
				)}
				{user ? null : passwordField}
				<Field label={t.users.role}>
					{(control) => (
						<Select
							id={control.id}
							value={String(roleId)}
							disabled={self}
							onChange={(next) => {
								setRoleId(Number(next));
							}}
							options={roles.roles
								.filter((entry) => entry.builtin !== 'admin' || me.admin)
								.map((entry) => ({ value: String(entry.id), label: roleName(entry) }))}
						/>
					)}
				</Field>
				{user && !self ? (
					<div className="x-settings">
						<ul>
							<SettingRow label={t.users.active}>
								{(control) => <Switch {...control} checked={active} onChange={setActive} />}
							</SettingRow>
						</ul>
					</div>
				) : null}
				{user && role?.builtin !== 'admin' ? (
					<details className="x-accordion" open={exceptions > 0 || undefined}>
						<summary>
							<span className="flex flex-wrap gap-x-2">
								{t.users.customPermissions}
								{exceptions > 0 ? (
									<span className="text-accent font-regular whitespace-nowrap">
										{t.users.exceptions(exceptions)}
									</span>
								) : null}
							</span>
						</summary>
						<div className="text-fg flex flex-col items-start gap-4 pt-2 *:w-full">
							<PermissionList
								known={roles.permissions}
								item={(permission) => (
									<PermissionSwitch
										key={permission}
										permission={permission}
										changed={changed(permission)}
										checked={
											changed(permission)
												? (overrides[permission] ?? false)
												: fromRole(permission)
										}
										onChange={(checked) => {
											const copy = { ...overrides };
											if (checked === fromRole(permission)) delete copy[permission];
											else copy[permission] = checked;
											setOverrides(copy);
										}}
									/>
								)}
							/>
							{exceptions > 0 ? (
								<Button
									size="sm"
									className="!w-auto"
									onClick={() => {
										setOverrides({});
									}}
								>
									{t.users.resetToRole}
								</Button>
							) : null}
						</div>
					</details>
				) : null}
				{user ? passwordField : null}
				{error ? (
					<p className="text-sm text-danger reveal" role="alert">
						{error}
					</p>
				) : null}
			</form>
			{confirmDialog}
		</Dialog>
	);
}

function RoleDialog({
	role,
	permissions,
	onClose,
	onSaved,
}: {
	role: Role | null;
	permissions: Permission[];
	onClose: () => void;
	onSaved: () => Promise<unknown>;
}) {
	const t = useT();
	const roleName = useRoleName();
	const formId = useId();
	const [name, setName] = useState(role?.name ?? '');
	const initial: Permission[] = role?.permissions ?? ['streams.view'];
	const [granted, setGranted] = useState(() => new Set(initial));
	const { busy, error, run } = useAction();
	const [confirmDialog, ask] = useConfirm();
	const [open, setOpen] = useState(true);
	const edited =
		name !== (role?.name ?? '') ||
		permissions.some((permission) => granted.has(permission) !== initial.includes(permission));
	const close = () => {
		setOpen(false);
	};

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		await run(async () => {
			const body = {
				name: name.trim(),
				permissions: permissions.filter((permission) => granted.has(permission)),
			};
			if (role) await api.patch(`/roles/${role.id}`, role.builtin ? { permissions: body.permissions } : body);
			else await api.post('/roles', body);
			await onSaved();
			toast.ok(t.common.saved);
			close();
		});
	};

	const removeRole = async () => {
		if (!role) return;
		const ok = await ask({
			title: t.users.deleteRoleTitle(roleName(role)),
			description: t.users.deleteRoleLead,
			icon: <Trash2 />,
			confirm: t.common.delete,
			cancel: t.common.cancel,
			tone: 'danger',
		});
		if (!ok) return;
		try {
			await api.delete(`/roles/${role.id}`);
			await onSaved();
			close();
		} catch (caught) {
			toast.error(caught);
		}
	};

	return (
		<Dialog
			open={open}
			onClose={onClose}
			// Edits are never lost to a click outside.
			closedby={edited ? 'closerequest' : 'any'}
			title={role ? roleName(role) : t.users.addRole}
			closeLabel={t.common.close}
			actions={
				<DialogActions
					formId={formId}
					busy={busy}
					creating={!role}
					onCancel={close}
					remove={
						role && !role.builtin ? { label: t.common.delete, onClick: () => void removeRole() } : undefined
					}
				/>
			}
		>
			<form id={formId} className="flex flex-col gap-6" onSubmit={(event) => void submit(event)}>
				{role?.builtin ? null : (
					<TextField
						label={t.users.roleName}
						required
						maxLength={40}
						value={name}
						onChange={(event) => {
							setName(event.target.value);
						}}
					/>
				)}
				<PermissionList
					known={permissions}
					item={(permission) => (
						<PermissionSwitch
							key={permission}
							permission={permission}
							checked={granted.has(permission)}
							onChange={(checked) => {
								const next = new Set(granted);
								if (checked) next.add(permission);
								else next.delete(permission);
								setGranted(next);
							}}
						/>
					)}
				/>
				{error ? (
					<p className="text-sm text-danger reveal" role="alert">
						{error}
					</p>
				) : null}
			</form>
			{confirmDialog}
		</Dialog>
	);
}
