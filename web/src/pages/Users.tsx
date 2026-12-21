import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
	UserRound,
	ShieldCheck,
	ArrowDown,
	ArrowUp,
	ArrowUpDown,
	Pencil,
	SlidersHorizontal,
	Lock,
	Plus,
	Trash2,
} from 'lucide-react';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import {
	SearchField,
	Options,
	IconButton,
	Button,
	Field,
	PasswordInput,
	Select,
	SettingRow,
	Settings,
	Switch,
	TextField,
	useConfirm,
} from 'xantoom-design/react';
import { currentLocale, useT } from '@/i18n';
import { affected, assignable, changes, within } from '@/lib/access';
import { useAction } from '@/lib/action';
import { type Permission, type Role, type User, api } from '@/lib/api';
import { formatDateTime, formatRelative } from '@/lib/format';
import { useCan, useMe } from '@/lib/session';
import { passwordIssue, validUsername } from '@/lib/setup';
import { Avatar } from '@/ui/Avatar';
import { FormDialog } from '@/ui/FormDialog';
import { ListSection } from '@/ui/ListSection';
import { PageLoading } from '@/ui/Spinner';
import { NoMatches, LoadFailure } from '@/ui/States';
import { toast } from '@/ui/Toasts';
import { useInputCheck } from '@/ui/useInputCheck';
import { Audit } from './Audit';
import { NotFound } from './NotFound';
import { Sessions } from './Sessions';

interface RolesResponse {
	roles: Role[];
	permissions: Permission[];
}

/** Permissions by what they are about, in the order they are shown. */
const GROUPS: { key: 'recordings' | 'channels' | 'admin'; permissions: Permission[] }[] = [
	{ key: 'recordings', permissions: ['streams.view', 'streams.download', 'streams.keep', 'streams.delete'] },
	{ key: 'channels', permissions: ['streamers.manage'] },
	{
		key: 'admin',
		permissions: ['stats.view', 'logs.view', 'users.manage', 'sessions.manage', 'audit.view', 'settings.manage'],
	},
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

type Column = 'name' | 'role' | 'rights' | 'activity';
type Entry = {
	id: number;
	name: string;
	role?: string;
	rights: number;
	detail?: string;
	activity: number | null;
	disabled?: boolean;
	self?: boolean;
	edit?: () => void;
};

function AccessTable({ accounts, entries, title }: { accounts: boolean; entries: Entry[]; title: string }) {
	const t = useT();
	const [sort, setSort] = useState<{ key: Column; descending: boolean }>({ key: 'name', descending: false });
	const collator = new Intl.Collator(currentLocale(), { numeric: true, sensitivity: 'base' });
	const rows = entries.toSorted((a, b) => {
		const x = a[sort.key],
			y = b[sort.key];
		if (x == null || y == null) return Number(x == null) - Number(y == null);
		const order = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y));
		return (sort.descending ? -order : order) || collator.compare(a.name, b.name);
	});
	const heading = (key: Column, label: string, className?: string) => {
		const active = sort.key === key;
		const Icon = active ? (sort.descending ? ArrowDown : ArrowUp) : ArrowUpDown;
		return (
			<th
				scope="col"
				className={className}
				data-numeric={key === 'rights' || (!accounts && key === 'activity') ? '' : undefined}
				aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : undefined}
			>
				<Button
					variant="ghost"
					size="sm"
					onClick={() => {
						setSort({
							key,
							descending: active ? !sort.descending : key === 'activity' || key === 'rights',
						});
					}}
				>
					{label}
					<Icon size={14} aria-hidden="true" />
				</Button>
			</th>
		);
	};
	return (
		<div className="x-table-scroll access-table" role="region" aria-label={title} tabIndex={0}>
			<table className="x-table" aria-label={title}>
				<thead>
					<tr>
						{heading('name', accounts ? t.users.username : t.users.role)}
						{accounts ? heading('role', t.users.role, 'access-role') : null}
						{heading('rights', t.users.permissions, 'access-rights')}
						{heading('activity', accounts ? t.access.lastLogin : t.access.members, 'access-activity')}
						<th scope="col">
							<span className="sr-only">{t.access.edit}</span>
						</th>
					</tr>
				</thead>
				<tbody data-long="">
					{rows.map((entry) => {
						const activity = accounts
							? entry.activity
								? t.users.lastLoginAt(formatRelative(entry.activity))
								: t.users.neverSignedIn
							: t.access.members + ' · ' + entry.activity;
						const label = t.access.edit + ' · ' + entry.name;
						return (
							<tr key={entry.id} className="relative">
								<td>
									<div className="flex items-center gap-3">
										{accounts ? <Avatar name={entry.name} src={null} size={32} /> : null}
										<div className="min-w-0 flex flex-col gap-1 [overflow-wrap:anywhere]">
											<span className="font-medium">
												{entry.name}
												{entry.self ? ' · ' + t.users.you : ''}
											</span>
											{entry.disabled ? (
												<span className="text-danger">{t.users.disabled}</span>
											) : null}
											{entry.role ? (
												<span className="access-inline-role text-fg-muted">{entry.role}</span>
											) : null}
											<span className="access-inline-rights text-fg-muted">
												{t.users.rights(entry.rights)}
											</span>
											{entry.detail ? (
												<span className="text-fg-muted">{entry.detail}</span>
											) : null}
											<span className="access-inline-activity text-fg-muted">{activity}</span>
										</div>
									</div>
								</td>
								{accounts ? (
									<td className="access-role [overflow-wrap:anywhere]">{entry.role}</td>
								) : null}
								<td data-numeric="" className="access-rights">
									{entry.rights}
								</td>
								<td className="access-activity" data-numeric={accounts ? undefined : ''}>
									{accounts ? (
										entry.activity ? (
											<time
												className="relative z-1"
												dateTime={new Date(entry.activity).toISOString()}
												data-tip={formatDateTime(entry.activity)}
											>
												{formatRelative(entry.activity)}
											</time>
										) : (
											t.users.neverSignedIn
										)
									) : (
										entry.activity
									)}
								</td>
								<td>
									{entry.edit ? (
										<IconButton
											className="access-edit"
											variant="ghost"
											label={label}
											onClick={entry.edit}
										>
											<Pencil size={16} />
										</IconButton>
									) : (
										<span
											className="flex justify-center text-fg-muted"
											data-tip={t.access.readonly}
										>
											<Lock size={16} aria-label={t.access.readonly} />
										</span>
									)}
								</td>
							</tr>
						);
					})}
				</tbody>
			</table>
		</div>
	);
}

type View = 'accounts' | 'roles' | 'sessions' | 'audit';

export function UsersPage() {
	const t = useT();
	const can = useCan('users.manage');
	const devices = useCan('sessions.manage');
	const audit = useCan('audit.view');
	const [selected, setSelected] = useState<View>('accounts');
	const views: { value: View; label: string }[] = [];
	if (can) views.push({ value: 'accounts', label: t.users.accounts }, { value: 'roles', label: t.users.roles });
	if (devices) views.push({ value: 'sessions', label: t.access.sessions });
	if (audit) views.push({ value: 'audit', label: t.access.audit });
	const view = views.find((v) => v.value === selected)?.value ?? views[0]?.value;
	if (!view) return <NotFound forbidden />;
	return (
		<div className="flex flex-col gap-6">
			{views.length === 1 ? (
				<h2 className="text-md">{views[0]?.label}</h2>
			) : (
				<>
					<div className="max-sm:hidden">
						<Options
							name="access"
							legend={t.access.section}
							options={views}
							value={view}
							onChange={setSelected}
						/>
					</div>
					<select
						aria-label={t.access.section}
						className="x-select sm:hidden"
						value={view}
						onChange={(e) => {
							setSelected(e.target.value as View);
						}}
					>
						{views.map((v) => (
							<option key={v.value} value={v.value}>
								{v.label}
							</option>
						))}
					</select>
				</>
			)}
			{view === 'sessions' ? (
				<Sessions all />
			) : view === 'audit' ? (
				<Audit />
			) : (
				<Directory view={view} key={view} />
			)}
		</div>
	);
}

function Directory({ view }: { view: 'roles' | 'accounts' }) {
	const t = useT();
	const a = t.access;
	const me = useMe();
	const users = useQuery({ queryKey: ['users', me.id], queryFn: async () => api.get<User[]>('/users') });
	const roles = useQuery({ queryKey: ['roles', me.id], queryFn: async () => api.get<RolesResponse>('/roles') });
	const roleName = useRoleName();
	const [editing, setEditing] = useState<User | 'new' | null>(null);
	const [roleEditing, setRoleEditing] = useState<Role | 'new' | null>(null);
	const [search, setSearch] = useState('');
	const [right, setRight] = useState('');
	const [roleId, setRoleId] = useState(0);
	const [status, setStatus] = useState('');
	const [expanded, setExpanded] = useState(false);
	const client = useQueryClient();
	const refresh = async () =>
		Promise.all(
			['users', 'roles', 'sessions', 'audit', 'me'].map(async (key) =>
				client.invalidateQueries({ queryKey: [key] }),
			),
		);
	if (users.isPending || roles.isPending) return <PageLoading />;
	if (users.error || roles.error)
		return (
			<LoadFailure
				error={users.error ?? roles.error}
				busy={users.isFetching || roles.isFetching}
				retry={() => {
					void users.refetch();
					void roles.refetch();
				}}
			/>
		);
	const allRoles = roles.data.roles;
	const roleById = new Map(allRoles.map((role) => [role.id, role]));
	const needle = search.toLowerCase().trim();
	const accounts = users.data.filter(
		(user) =>
			(!roleId || user.role_id === roleId) &&
			(!right || user.permissions.some((p) => p === right)) &&
			(!status ||
				(status === 'changed'
					? Object.keys(user.overrides).length > 0
					: user.disabled === (status === 'disabled'))) &&
			(user.username + ' ' + roleName(roleById.get(user.role_id))).toLowerCase().includes(needle),
	);
	const filteredRoles = allRoles.filter(
		(role) =>
			(!right || role.builtin === 'admin' || role.permissions.some((p) => p === right)) &&
			roleName(role).toLowerCase().includes(needle),
	);
	const byAccount = view === 'accounts';
	const count = byAccount ? accounts.length : filteredRoles.length;
	const title = byAccount ? t.users.accounts : t.users.roles;
	const add = byAccount ? t.users.add : t.users.addRole;
	const entries: Entry[] = byAccount
		? accounts.map((user) => {
				const role = roleById.get(user.role_id);
				const locked =
					!me.admin && (user.id === me.id || role?.builtin === 'admin' || !within(me, user.permissions));
				const exceptions = Object.keys(user.overrides).length;
				return {
					id: user.id,
					name: user.username,
					self: user.id === me.id,
					role: roleName(role),
					disabled: user.disabled,
					rights: user.permissions.length,
					detail: exceptions ? t.users.exceptions(exceptions) : undefined,
					activity: user.last_login_at,
					edit: locked
						? undefined
						: () => {
								setEditing(user);
							},
				};
			})
		: filteredRoles.map((role) => {
				const locked =
					role.builtin === 'admin' ||
					(!me.admin && (role.id === me.role_id || !within(me, role.permissions)));
				return {
					id: role.id,
					name: roleName(role),
					activity: role.users,
					rights: role.builtin === 'admin' ? roles.data.permissions.length : role.permissions.length,
					detail:
						role.builtin === 'admin'
							? t.users.adminRole
							: role.permissions.map((p) => t.users.perm[p] ?? p).join(', '),
					edit: locked
						? undefined
						: () => {
								setRoleEditing(role);
							},
				};
			});
	return (
		<>
			<div className="flex flex-wrap gap-2">
				<SearchField
					clearLabel={t.common.clearSearch}
					className="flex-1 sm:basis-full xl:flex-[1_1_16rem] min-w-0"
					label={a.find}
					placeholder={a.find}
					value={search}
					onChange={setSearch}
				/>
				<IconButton
					className="sm:hidden"
					label={t.logs.advanced}
					aria-expanded={expanded}
					aria-pressed={expanded || !!right || !!roleId || !!status}
					onClick={() => {
						setExpanded(!expanded);
					}}
				>
					<SlidersHorizontal size={18} />
				</IconButton>
				<div className={expanded ? 'grid gap-2 w-full sm:contents' : 'hidden sm:contents'}>
					{byAccount ? (
						<>
							<Select
								aria-label={t.users.role}
								className="sm:w-auto max-w-full sm:max-w-56"
								value={String(roleId)}
								onChange={(value) => {
									setRoleId(Number(value));
								}}
								search={t.common.choiceSearch}
								options={[
									{ value: '0', label: a.allRoles },
									...allRoles.map((role) => ({ value: String(role.id), label: roleName(role) })),
								]}
							/>

							<select
								className="x-select sm:w-auto max-w-full"
								value={status}
								aria-label={a.anyState}
								onChange={(e) => {
									setStatus(e.target.value);
								}}
							>
								<option value="">{a.anyState}</option>
								<option value="active">{t.users.enabled}</option>
								<option value="disabled">{t.users.disabled}</option>
								<option value="changed">{t.users.customPermissions}</option>
							</select>
						</>
					) : null}
					<select
						className="x-select sm:w-auto max-w-full"
						aria-label={a.filter}
						value={right}
						onChange={(e) => {
							setRight(e.target.value);
						}}
					>
						<option value="">{a.anyRight}</option>
						{roles.data.permissions.map((p) => (
							<option key={p} value={p}>
								{t.users.perm[p] ?? p}
							</option>
						))}
					</select>
				</div>
			</div>
			<ListSection
				title={title}
				count={count}
				unframed
				actions={
					<Button
						variant="primary"
						data-tip={add}
						aria-label={add}
						disabled={byAccount && !allRoles.some((r) => assignable(me, r))}
						onClick={() => {
							if (byAccount) setEditing('new');
							else setRoleEditing('new');
						}}
					>
						<Plus size={16} />
						{t.common.add}
					</Button>
				}
			>
				{count ? (
					<AccessTable accounts={byAccount} entries={entries} title={title} />
				) : (
					<NoMatches
						reset={() => {
							setSearch('');
							setRight('');
							setRoleId(0);
							setStatus('');
						}}
					/>
				)}
			</ListSection>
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
					accounts={users.data}
					roles={allRoles}
					onClose={() => {
						setRoleEditing(null);
					}}
					onSaved={refresh}
				/>
			) : null}
		</>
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
	const choices = roles.roles.filter((r) => assignable(me, r));
	const fallbackRole = choices.find((r) => r.builtin === 'user')?.id ?? choices[0]?.id ?? 0;
	const [username, setUsername] = useState(user?.username ?? '');
	const [password, setPassword] = useState('');
	const login = useInputCheck(!user && !validUsername(username) ? t.serverErrors.invalid_username : undefined);
	const issue = user && !password ? null : passwordIssue(password);
	const secret = useInputCheck(issue ? t.serverErrors[issue] : undefined);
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
	const exceptions = Object.keys(overrides).length;
	const effective = roles.permissions.filter((p) => role?.builtin === 'admin' || (overrides[p] ?? fromRole(p)));
	const patch = user ? changes(user.overrides, role?.builtin === 'admin' ? {} : overrides, roles.permissions) : {};
	const edited =
		password !== '' ||
		username !== (user?.username ?? '') ||
		roleId !== (user?.role_id ?? fallbackRole) ||
		active === (user?.disabled ?? false) ||
		(!self && Object.keys(patch).length > 0);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (user && !edited) {
			close();
			return;
		}
		await run(async () => {
			if (user) {
				await api.patch('/users/' + user.id, {
					...(roleId !== user.role_id ? { role_id: roleId } : {}),
					...(active === user.disabled ? { disabled: !active } : {}),
					...(!self && Object.keys(patch).length ? { overrides: patch } : {}),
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
		await run(async () => {
			await api.delete(`/users/${user.id}`);
			await onSaved();
			close();
		});
	};

	// Last for someone who has an account: it is rarely what brings an administrator here.
	const passwordField = (
		<Field
			label={user ? t.users.newPassword : t.users.password}
			error={secret.error}
			hint={secret.error ? undefined : user ? t.users.newPasswordHint : t.auth.passwordHint}
		>
			{(control) => (
				<PasswordInput
					{...control}
					{...secret.input}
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
		<FormDialog
			open={open}
			onClose={onClose}
			edited={edited}
			icon={<UserRound />}
			size="lg"
			title={user ? user.username : t.users.add}
			description={
				user
					? user.last_login_at
						? t.users.lastLoginAt(formatRelative(user.last_login_at))
						: t.users.neverSignedIn
					: undefined
			}
			formId={formId}
			busy={busy}
			creating={!user}
			onCancel={close}
			remove={user && !self ? { label: t.common.delete, onClick: () => void removeUser() } : undefined}
		>
			<form inert={busy} id={formId} className="flex flex-col gap-6" onSubmit={(event) => void submit(event)}>
				{user ? null : (
					<TextField
						label={t.users.username}
						{...login.input}
						spellCheck={false}
						hint={login.error ? undefined : t.serverErrors.invalid_username}
						error={login.error}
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
							search={t.common.choiceSearch}
							disabled={self || (!!user && !me.admin)}
							onChange={(next) => {
								setRoleId(Number(next));
							}}
							options={roles.roles
								.filter((entry) => entry.id === user?.role_id || assignable(me, entry))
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
				<div className="text-sm flex flex-col gap-1">
					<span className="font-medium">
						{t.access.effective} · {effective.length}/{roles.permissions.length}
					</span>
					<p className="text-fg-muted">
						{effective.map((p) => t.users.perm[p] ?? p).join(', ') || t.users.rights(0)}
					</p>
				</div>
				{user && !self && role?.builtin !== 'admin' ? (
					<details className="x-accordion">
						<summary>
							{t.users.customPermissions} · {t.users.exceptions(exceptions)}
						</summary>
						<div className="flex flex-col gap-4 pt-3">
							<p className="text-sm text-fg-muted">{t.access.overrides}</p>
							<PermissionList
								known={roles.permissions}
								item={(p) => (
									<SettingRow
										key={p}
										label={t.users.perm[p] ?? p}
										description={effective.includes(p) ? t.access.allowed : t.access.denied}
									>
										{(control) => (
											<Select
												{...control}
												value={
													overrides[p] === undefined
														? 'inherit'
														: overrides[p]
															? 'allow'
															: 'deny'
												}
												options={[
													{ value: 'inherit', label: t.access.inherit },
													{ value: 'allow', label: t.access.allow },
													{ value: 'deny', label: t.access.deny },
												]}
												disabled={!me.admin && !me.permissions.includes(p)}
												onChange={(v) => {
													const next = { ...overrides };
													if (v === 'inherit') delete next[p];
													else next[p] = v === 'allow';
													setOverrides(next);
												}}
											/>
										)}
									</SettingRow>
								)}
							/>
							{exceptions ? (
								<Button
									size="sm"
									className="self-start"
									onClick={() => {
										setOverrides(
											Object.fromEntries(
												Object.entries(overrides).filter(
													([p]) => !me.admin && !me.permissions.includes(p as Permission),
												),
											),
										);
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
		</FormDialog>
	);
}

function RoleDialog({
	role,
	accounts,
	roles,
	permissions,
	onClose,
	onSaved,
}: {
	role: Role | null;
	accounts: User[];
	roles: Role[];
	permissions: Permission[];
	onClose: () => void;
	onSaved: () => Promise<unknown>;
}) {
	const t = useT();
	const roleName = useRoleName();
	const formId = useId();
	const [name, setName] = useState(role?.name ?? '');
	const length = Array.from(name.trim()).length;
	const roleField = useInputCheck(length < 1 || length > 40 ? t.serverErrors.invalid_name : undefined);
	const me = useMe();
	const initial: Permission[] =
		role?.permissions ?? (me.admin || me.permissions.includes('streams.view') ? ['streams.view'] : []);
	const [template, setTemplate] = useState(0);
	const [granted, setGranted] = useState(() => new Set(initial));
	const impacted = role ? affected(accounts, role, granted, permissions) : [];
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
		if (role && !edited) {
			close();
			return;
		}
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
			description: t.users.deleteRoleLead + ' ' + t.access.members + ' · ' + role.users,
			icon: <Trash2 />,
			confirm: t.common.delete,
			cancel: t.common.cancel,
			tone: 'danger',
		});
		if (!ok) return;
		await run(async () => {
			await api.delete(`/roles/${role.id}`);
			await onSaved();
			close();
		});
	};

	return (
		<FormDialog
			open={open}
			onClose={onClose}
			edited={edited}
			icon={<ShieldCheck />}
			size="lg"
			title={role ? roleName(role) : t.users.addRole}
			formId={formId}
			busy={busy}
			creating={!role}
			onCancel={close}
			remove={role && !role.builtin ? { label: t.common.delete, onClick: () => void removeRole() } : undefined}
		>
			<form inert={busy} id={formId} className="flex flex-col gap-6" onSubmit={(event) => void submit(event)}>
				{role?.builtin ? null : (
					<TextField
						label={t.users.roleName}
						required
						{...roleField.input}
						error={roleField.error}
						hint={
							roleField.error ? undefined : (
								<span className="block text-end tabular-nums">{length}/40</span>
							)
						}
						value={name}
						onChange={(event) => {
							setName(event.target.value);
						}}
					/>
				)}
				{!role ? (
					<Select
						label={t.access.template}
						value={String(template)}
						search={t.common.choiceSearch}
						onChange={(value) => {
							const id = Number(value);
							setTemplate(id);
							setGranted(new Set(roles.find((r) => r.id === id)?.permissions ?? initial));
						}}
						options={[
							{ value: '0', label: t.access.custom },
							...roles
								.filter((r) => r.builtin !== 'admin' && assignable(me, r))
								.map((r) => ({ value: String(r.id), label: roleName(r) })),
						]}
					/>
				) : null}
				<div className="text-sm text-fg-muted [overflow-wrap:anywhere]" aria-live="polite">
					<p>{t.users.rights(granted.size)}</p>
					{role ? (
						<p>
							{t.access.impact} · {impacted.length}/{role.users}{' '}
							{impacted.length ? ' · ' + impacted.map((u) => u.username).join(', ') : null}
						</p>
					) : null}
				</div>
				<PermissionList
					known={permissions}
					item={(p) => (
						<SettingRow key={p} label={t.users.perm[p] ?? p}>
							{(control) => (
								<Switch
									{...control}
									checked={granted.has(p)}
									disabled={!me.admin && !me.permissions.includes(p)}
									onChange={(checked) => {
										const next = new Set(granted);
										if (checked) next.add(p);
										else next.delete(p);
										setGranted(next);
										setTemplate(0);
									}}
								/>
							)}
						</SettingRow>
					)}
				/>
				{error ? (
					<p className="text-sm text-danger reveal" role="alert">
						{error}
					</p>
				) : null}
			</form>
			{confirmDialog}
		</FormDialog>
	);
}
