import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { KeyRound, LogOut, Moon, Search, ShieldCheck, Sun, X } from 'lucide-react';
import { type FormEvent, Suspense, useEffect, useId, useRef, useState } from 'react';
import {
	Brand,
	Dialog,
	Field,
	Flag,
	type FlagCode,
	IconButton,
	LanguageMenu,
	Menu,
	MenuGroup,
	MenuItem,
	MenuLabel,
	MenuSeparator,
	PasswordInput,
	SystemIcon,
	ThemeCycle,
} from 'xantoom-design/react';
import { LOCALES, type Locale, useLocale, useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { type Alert, ApiError, api } from '@/lib/api';
import { meQuery, useCan, useMe } from '@/lib/session';
import { type Theme, usePrefs } from '@/stores/prefs';
import { Avatar } from '@/ui/Avatar';
import { DialogActions } from '@/ui/DialogActions';
import { PageLoading } from '@/ui/Spinner';
import { toast } from '@/ui/Toasts';
import { type AdminPath, firstAdminPage } from './Admin';
import { ChannelSearch } from './ChannelSearch';

/** Open alerts, polled for the dot on the administration button. */
function useOpenAlerts(): number {
	const can = useCan('logs.view');
	const { data } = useQuery({
		queryKey: ['alerts'],
		queryFn: async () => api.get<Alert[]>('/alerts'),
		enabled: can,
		refetchInterval: 60_000,
	});
	return data?.filter((alert) => !alert.resolved && alert.level !== 'info').length ?? 0;
}

export function Shell() {
	const t = useT();
	const me = useMe();
	// Only what the bar needs from the address: it doesn't draw again on every page change.
	const studio = useRouterState({ select: (state) => /^\/[^/]+\/\d+$/.test(state.location.pathname) });
	const inAdmin = useRouterState({ select: (state) => state.location.pathname.startsWith('/admin') });
	const alerts = useOpenAlerts();
	const [searching, setSearching] = useState(false);
	const [revealed, setRevealed] = useState(false);
	const admin = firstAdminPage(me);
	// On a recording the picture takes the whole window: the bar slides over it from the top edge.
	const hidden = studio && !revealed;
	const header = useRef<HTMLElement>(null);

	// Shown over a recording: it goes away once the pointer moves below it.
	useEffect(() => {
		if (!studio || !revealed) return;
		const onMove = (event: PointerEvent) => {
			const bar = header.current;
			if (!bar || bar.contains(document.activeElement)) return;
			if (event.clientY > bar.getBoundingClientRect().bottom + 24) setRevealed(false);
		};
		document.addEventListener('pointermove', onMove);
		return () => {
			document.removeEventListener('pointermove', onMove);
		};
	}, [studio, revealed]);

	return (
		<div className="flex min-h-dvh flex-col">
			<a
				href="#main"
				onClick={(event) => {
					// Moves the focus without touching the address, which the router reads.
					event.preventDefault();
					document.getElementById('main')?.focus();
				}}
				className="x-skip-link"
			>
				{t.common.skipToContent}
			</a>
			{hidden ? (
				<div
					aria-hidden
					className="fixed inset-x-0 top-0 z-50 h-3"
					onPointerEnter={() => {
						setRevealed(true);
					}}
				/>
			) : null}
			<header
				data-x-pinned
				ref={header}
				onFocus={() => {
					if (studio) setRevealed(true);
				}}
				onBlur={(event) => {
					if (studio && !event.currentTarget.contains(event.relatedTarget)) setRevealed(false);
				}}
				className={`bg-bg border-line z-40 border-b transition-transform duration-200 ease-out ${studio ? 'fixed inset-x-0 top-0' : 'sticky top-0'} ${hidden ? '-translate-y-full' : ''}`}
			>
				<div className="mx-auto flex h-16 max-w-[120rem] items-center gap-2 px-4 sm:gap-3 sm:px-6">
					{searching ? (
						<>
							<ChannelSearch
								onDone={() => {
									setSearching(false);
								}}
							/>
							<IconButton
								label={t.common.close}
								onClick={() => {
									setSearching(false);
								}}
							>
								<X size={20} />
							</IconButton>
						</>
					) : (
						<>
							<Link to="/" className="flex flex-none items-center gap-2.5 rounded-sm" aria-label="Vixion">
								<Brand name="vixion" size={30} />
								<span className="text-xl hidden font-bold lg:inline">Vixion</span>
							</Link>
							<div className="mx-auto hidden w-full max-w-xl px-2 sm:block">
								<ChannelSearch />
							</div>
							<div className="flex-1 sm:hidden" />
							<IconButton
								label={t.search.label}
								className="sm:hidden"
								onClick={() => {
									setSearching(true);
								}}
							>
								<Search size={20} />
							</IconButton>
							<div className="flex items-center gap-1 max-lg:hidden">
								<ThemeButton />
								<LocaleMenu />
								{admin ? (
									<Link
										to={admin}
										aria-label={alerts > 0 ? t.nav.adminAlerts(alerts) : t.nav.admin}
										data-tip={t.nav.admin}
										aria-current={inAdmin ? 'page' : undefined}
										className="text-fg-faint hover:text-fg hover:bg-raised aria-[current=page]:text-fg aria-[current=page]:bg-raised relative grid size-10 place-items-center rounded-sm transition-colors"
									>
										<ShieldCheck size={20} />
										{alerts > 0 ? (
											<span
												className="bg-danger absolute top-2 right-2 size-2 rounded-full"
												aria-hidden
											/>
										) : null}
									</Link>
								) : null}
							</div>
							<AccountMenu admin={admin} alerts={alerts} />
						</>
					)}
				</div>
			</header>
			<main id="main" tabIndex={-1} className="flex-1 outline-none">
				<Suspense fallback={<PageLoading />}>
					<Outlet />
				</Suspense>
			</main>
		</div>
	);
}

const THEMES: Theme[] = ['system', 'light', 'dark'];

/** The design system's theme switch, stepping through system, light and dark; the choice is kept with the prefs. */
export function ThemeButton() {
	const t = useT();
	const theme = usePrefs((state) => state.theme);
	const setPrefs = usePrefs((state) => state.set);
	return (
		<ThemeCycle
			value={theme}
			labels={t.nav.themeTip}
			icons={{ system: <SystemIcon size={20} />, light: <Sun size={20} />, dark: <Moon size={20} /> }}
			onChange={(next) => {
				setPrefs({ theme: next });
			}}
		/>
	);
}

function pickLocale(setPrefs: (changes: { locale: Locale }) => void, next: Locale) {
	setPrefs({ locale: next });
	// Remembered on the account too, for other devices.
	void api.patch('/me', { locale: next }).catch(() => undefined);
}

/** Each language's flag, beside its name (English is the United Kingdom's). */
const FLAGS: Record<Locale, FlagCode> = { en: 'gb', fr: 'fr' };

/** The design system's language menu: the language icon, then every language with its flag and its own name. */
export function LocaleMenu() {
	const t = useT();
	const locale = useLocale();
	const setPrefs = usePrefs((state) => state.set);
	return (
		<LanguageMenu
			label={t.nav.language}
			value={locale}
			onChange={(next) => {
				pickLocale(setPrefs, next);
			}}
			languages={(Object.keys(LOCALES) as Locale[]).map((code) => ({
				code,
				name: LOCALES[code],
				flag: FLAGS[code],
			}))}
		/>
	);
}

/**
 * The account, and below the large breakpoint the theme, the language and the administration too:
 * there they get their name, which an icon alone can't give on a touch screen.
 */
function AccountMenu({ admin, alerts }: { admin: AdminPath | null; alerts: number }) {
	const t = useT();
	const me = useMe();
	const navigate = useNavigate();
	const theme = usePrefs((state) => state.theme);
	const locale = useLocale();
	const setPrefs = usePrefs((state) => state.set);
	const themeIcons = { system: <SystemIcon size={16} />, light: <Sun size={16} />, dark: <Moon size={16} /> };
	const themeNames = { system: t.nav.themeSystem, light: t.nav.themeLight, dark: t.nav.themeDark };
	const client = useQueryClient();
	const [password, setPassword] = useState(false);

	const signOut = async () => {
		try {
			await api.post('/auth/logout');
		} catch (error) {
			// Signed out already: done. Otherwise the session still holds on the server, and showing
			// the sign-in page would only hide that until the next refresh signs back in.
			if (!(error instanceof ApiError && error.status === 401)) {
				toast.error(error);
				return;
			}
		}
		client.clear();
		client.setQueryData(['setup'], { needed: false });
		client.setQueryData(meQuery.queryKey, null);
	};

	return (
		<>
			<Menu
				label={t.nav.account}
				trigger={(props) => (
					<button
						type="button"
						{...props}
						aria-label={t.nav.account}
						data-tip={t.nav.account}
						className={`hover:bg-raised flex h-10 flex-none items-center gap-2.5 rounded-sm px-1.5 transition-colors lg:pe-3 ${props['aria-expanded'] ? 'bg-raised' : ''}`}
					>
						<span className="relative flex-none">
							<Avatar src={null} name={me.username} size={30} />
							{alerts > 0 ? (
								<span
									className="bg-danger ring-bg absolute -top-0.5 -right-0.5 size-2.5 rounded-full ring-2 lg:hidden"
									aria-hidden
								/>
							) : null}
						</span>
						<span className="text-sm hidden max-w-36 truncate font-medium lg:inline">{me.username}</span>
					</button>
				)}
			>
				<div className="px-2.5 pt-2 pb-2">
					<div className="text-sm font-medium">{me.username}</div>
					<div className="text-sm text-fg-faint">{t.users.roleNames[me.role] ?? me.role}</div>
				</div>
				<MenuSeparator />
				<div className="lg:hidden">
					{admin ? (
						<>
							<MenuItem
								icon={<ShieldCheck size={16} />}
								onSelect={() => {
									void navigate({ to: admin });
								}}
							>
								<span className="flex items-center gap-2">
									{t.nav.admin}
									{alerts > 0 ? (
										<span className="bg-danger-fill text-xs grid h-5 min-w-5 place-items-center rounded-full px-1.5 font-medium text-white">
											{alerts}
										</span>
									) : null}
								</span>
							</MenuItem>
							<MenuSeparator />
						</>
					) : null}
					<MenuLabel>{t.nav.theme}</MenuLabel>
					<MenuGroup label={t.nav.theme}>
						{THEMES.map((value) => (
							<MenuItem
								key={value}
								icon={themeIcons[value]}
								checked={theme === value}
								onSelect={() => {
									setPrefs({ theme: value });
								}}
							>
								{themeNames[value]}
							</MenuItem>
						))}
					</MenuGroup>
					<MenuLabel>{t.nav.language}</MenuLabel>
					<MenuGroup label={t.nav.language}>
						{(Object.keys(LOCALES) as Locale[]).map((value) => (
							<MenuItem
								key={value}
								icon={<Flag code={FLAGS[value]} />}
								checked={locale === value}
								onSelect={() => {
									pickLocale(setPrefs, value);
								}}
							>
								<span lang={value}>{LOCALES[value]}</span>
							</MenuItem>
						))}
					</MenuGroup>
					<MenuSeparator />
				</div>
				<MenuItem
					icon={<KeyRound size={16} />}
					onSelect={() => {
						setPassword(true);
					}}
				>
					{t.nav.password}
				</MenuItem>
				<MenuItem icon={<LogOut size={16} />} onSelect={() => void signOut()}>
					{t.nav.signOut}
				</MenuItem>
			</Menu>
			{password ? (
				<PasswordDialog
					onClose={() => {
						setPassword(false);
					}}
				/>
			) : null}
		</>
	);
}

/** Mounted only while it shows: what was typed is gone with it. */
function PasswordDialog({ onClose }: { onClose: () => void }) {
	const t = useT();
	const formId = useId();
	const [open, setOpen] = useState(true);
	const [current, setCurrent] = useState('');
	const [next, setNext] = useState('');
	// The field the server's answer is about.
	const [wrong, setWrong] = useState<'current' | 'next'>('next');
	const { busy, error, run } = useAction();
	const close = () => {
		setOpen(false);
	};

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		await run(
			async () => {
				await api.patch('/me', { current_password: current, new_password: next });
				toast.ok(t.auth.passwordChanged);
				close();
			},
			(caught) => {
				setWrong(caught instanceof ApiError && caught.code === 'bad_credentials' ? 'current' : 'next');
				return undefined;
			},
		);
	};

	const pwLabels = { show: t.auth.showPassword, hide: t.auth.hidePassword };

	return (
		<Dialog
			open={open}
			onClose={onClose}
			// What is typed is never lost to a click outside.
			closedby={current || next ? 'closerequest' : 'any'}
			title={t.nav.password}
			closeLabel={t.common.close}
			actions={<DialogActions formId={formId} busy={busy} onCancel={close} />}
		>
			<form id={formId} className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
				<Field label={t.auth.currentPassword} error={wrong === 'current' ? (error ?? undefined) : undefined}>
					{(control) => (
						<PasswordInput
							{...control}
							labels={pwLabels}
							autoComplete="current-password"
							required
							value={current}
							onChange={(event) => {
								setCurrent(event.target.value);
							}}
						/>
					)}
				</Field>
				<Field
					label={t.auth.newPassword}
					hint={t.auth.passwordHint}
					error={wrong === 'next' ? (error ?? undefined) : undefined}
				>
					{(control) => (
						<PasswordInput
							{...control}
							labels={pwLabels}
							autoComplete="new-password"
							required
							minLength={8}
							value={next}
							onChange={(event) => {
								setNext(event.target.value);
							}}
						/>
					)}
				</Field>
			</form>
		</Dialog>
	);
}
