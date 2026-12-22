import { useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import { KeyRound, LogOut, MonitorSmartphone, Moon, Search, Settings2, Sun, X } from 'lucide-react';
import { type FormEvent, Suspense, useEffect, useId, useRef, useState } from 'react';
import { toast as banner } from 'xantoom-design/js';
import {
	Brand,
	Dialog,
	Field,
	Flag,
	type FlagCode,
	IconButton,
	LanguageMenu,
	Menu,
	MenuItem,
	LanguagesIcon,
	MenuSeparator,
	PasswordInput,
	SystemIcon,
	ThemeCycle,
} from 'xantoom-design/react';
import { LOCALES, type Locale, useLocale, useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { alertText } from '@/lib/alerts';
import { ApiError, api } from '@/lib/api';
import { notify } from '@/lib/events';
import { meQuery, useCan, useMe } from '@/lib/session';
import { passwordIssue } from '@/lib/setup';
import { useNotices } from '@/stores/notices';
import { type Theme, usePrefs } from '@/stores/prefs';
import { useOpen } from '@/ui/alertCount';
import { Avatar } from '@/ui/Avatar';
import { DiskSpace } from '@/ui/Disk';
import { FormDialog } from '@/ui/FormDialog';
import { focusContent } from '@/ui/pageNavigation';
import { PageLoading } from '@/ui/Spinner';
import { toast } from '@/ui/Toasts';
import { useInputCheck } from '@/ui/useInputCheck';
import { firstAdminPage } from './Admin';
import { ChannelSearch } from './ChannelSearch';
import { Sessions } from './Sessions';

/** The first response establishes a baseline. Never replay old alerts on sign-in or unmute. */
function useOpenAlerts(): number {
	const can = useCan('logs.view');
	const { id } = useMe();
	const [prefs] = useNotices();
	const t = useT();
	const navigate = useNavigate();
	const notice = useRef<ReturnType<typeof banner> | null>(null);
	useEffect(
		() => () => {
			notice.current?.dismiss();
			notice.current = null;
		},
		[id, can, prefs],
	);
	const previous = useRef<{ owner: number; last: number } | null>(null);
	const { data, count } = useOpen();
	useEffect(() => {
		if (!can || !data) {
			previous.current = null;
			return;
		}
		const old = previous.current;
		previous.current = { owner: id, last: data.reduce((max, a) => Math.max(max, a.id), 0) };
		if (!old || old.owner !== id || !prefs.banners) return;
		const incoming = data.filter(
			(a) => a.id > old.last && a.created_at >= prefs.until && notify(a, prefs, Date.now()),
		);
		const first = incoming.find((a) => a.level === 'error') ?? incoming[0];
		if (!first) return;
		notice.current?.dismiss();
		notice.current = banner(incoming.length > 1 ? t.logs.newAlerts(incoming.length) : alertText(first, t).title, {
			tone: first.level === 'error' ? 'danger' : 'warning',
			timeout: 8000,
			action: {
				label: t.logs.alerts,
				onSelect: () => {
					void navigate({ to: '/admin/logs' });
				},
			},
		});
	}, [can, data, id, navigate, prefs, t]);
	return count;
}

export function Shell() {
	const t = useT();
	const me = useMe();
	const path = useRouterState({ select: (state) => state.location.pathname });
	const studio = /^\/[^/]+\/\d+$/.test(path);
	const inAdmin = path === '/admin' || path.startsWith('/admin/');
	const alerts = useOpenAlerts();
	const [searching, setSearching] = useState(false);
	const [revealed, setRevealed] = useState(false);
	const admin = firstAdminPage(me);
	// On a recording the picture takes the whole window: the bar slides over it from the top edge.
	const hidden = studio && !revealed && !searching;
	const closeSearch = () => {
		setSearching(false);
		requestAnimationFrame(() => {
			document.getElementById('open-channel-search')?.focus();
		});
	};
	// The search isn't on the page until it is asked for.
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
			const target = event.target as HTMLElement | null;
			if (target?.closest('input, textarea, select, [contenteditable]')) return;
			if (event.key === '/' || (event.key === 'k' && (event.ctrlKey || event.metaKey))) {
				event.preventDefault();
				setSearching(true);
			}
		};
		window.addEventListener('keydown', onKey);
		return () => {
			window.removeEventListener('keydown', onKey);
		};
	}, []);
	const router = useRouter();
	useEffect(
		() =>
			router.subscribe('onResolved', ({ pathChanged, fromLocation }) => {
				if (pathChanged && fromLocation) {
					setSearching(false);
					setRevealed(false);
					focusContent(true);
				}
			}),
		[router],
	);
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
		<div className="app-shell group/shell flex min-h-dvh flex-col">
			<a
				href="#main"
				onClick={(event) => {
					// Moves the focus without touching the address, which the router reads.
					event.preventDefault();
					focusContent(false);
				}}
				className="x-skip-link"
			>
				{t.common.skipToContent}
			</a>
			{hidden ? (
				<div
					aria-hidden
					className="hidden group-has-[.studio]/shell:block fixed inset-x-0 top-0 z-50 h-3"
					onPointerMove={() => {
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
				className={`bg-bg border-line z-40 border-b motion-safe:transition-[translate] duration-base ease-out sticky top-0 group-has-[.studio]/shell:fixed group-has-[.studio]/shell:inset-x-0 ${hidden ? 'group-has-[.studio]/shell:-translate-y-full' : ''}`}
			>
				<div className="page-edges flex h-16 items-center gap-4 sm:gap-10">
					{searching ? (
						<>
							<ChannelSearch onDone={closeSearch} />
							<IconButton label={t.common.close} onClick={closeSearch}>
								<X size={20} />
							</IconButton>
						</>
					) : (
						<>
							<Link
								to="/"
								className="flex h-11 flex-none items-center gap-2.5 rounded-sm text-lg font-bold"
								aria-label={'Vixion · ' + t.nav.streamers}
								viewTransition
							>
								<Brand name="vixion" size={30} />
								<span className="max-md:hidden">Vixion</span>
							</Link>
							<nav aria-label={t.nav.main} className="main-nav">
								<Link to="/" activeOptions={{ exact: true }} viewTransition>
									{t.nav.streamers}
								</Link>
								<Link to="/-/library" viewTransition>
									{t.library.title}
								</Link>
							</nav>
							<div className="ms-auto flex flex-none items-center gap-1 text-fg-muted">
								<DiskSpace />
								<IconButton
									id="open-channel-search"
									label={t.search.label}
									shortcut="/"
									onClick={() => {
										setSearching(true);
									}}
								>
									<Search />
								</IconButton>
								{admin ? (
									<Link
										to={admin}
										aria-label={alerts > 0 ? t.nav.adminAlerts(alerts) : t.nav.settings}
										data-tip={alerts > 0 ? t.nav.adminAlerts(alerts) : t.nav.settings}
										aria-current={inAdmin ? 'page' : undefined}
										className="x-button relative"
										data-variant="ghost"
										data-icon=""
										viewTransition
									>
										<Settings2 />
										{alerts > 0 ? (
											<span className="alert-count" aria-hidden>
												{alerts > 99 ? '99+' : alerts}
											</span>
										) : null}
									</Link>
								) : null}
								<AccountMenu />
							</div>
						</>
					)}
				</div>
			</header>
			<main
				id="main"
				tabIndex={-1}
				onFocus={() => {
					if (studio) setRevealed(false);
					if (searching) setSearching(false);
				}}
				className="flex-1 focus-visible:-outline-offset-2"
			>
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
export function LocaleMenu({ signedIn = true }: { signedIn?: boolean }) {
	const t = useT();
	const locale = useLocale();
	const setPrefs = usePrefs((state) => state.set);
	return (
		<LanguageMenu
			label={t.nav.language}
			value={locale}
			onChange={(next) => {
				if (signedIn) pickLocale(setPrefs, next);
				else setPrefs({ locale: next });
			}}
			languages={(Object.keys(LOCALES) as Locale[]).map((code) => ({
				code,
				name: LOCALES[code],
				flag: FLAGS[code],
			}))}
		/>
	);
}

/** The menu item is hidden by the time its dialog closes. Return focus to the visible trigger. */
function AccountMenu() {
	const t = useT();
	const me = useMe();
	const trigger = useRef<HTMLButtonElement>(null);
	const theme = usePrefs((state) => state.theme);
	const locale = useLocale();
	const setPrefs = usePrefs((state) => state.set);
	const themeIcons = { system: <SystemIcon size={16} />, light: <Sun size={16} />, dark: <Moon size={16} /> };
	const themeNames = { system: t.nav.themeSystem, light: t.nav.themeLight, dark: t.nav.themeDark };
	const client = useQueryClient();
	const [password, setPassword] = useState(false);
	const [sessions, setSessions] = useState(false);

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
				className="w-72"
				trigger={(props) => (
					<button
						type="button"
						{...props}
						ref={trigger}
						aria-label={t.nav.account}
						data-tip={t.nav.account}
						data-tip-sub={me.username}
						className="x-button"
						data-variant="ghost"
						data-icon=""
					>
						<Avatar src={null} name={me.username} size={28} />
					</button>
				)}
			>
				<div className="flex items-center gap-3 p-3">
					<Avatar src={null} name={me.username} size={36} />
					<div className="min-w-0 text-md">
						<p className="font-bold truncate" data-tip={me.username}>
							{me.username}
						</p>
						<p className="text-fg-muted truncate" data-tip={me.server_name || undefined}>
							{t.users.roleNames[me.role] ?? me.role}
							{me.server_name ? ' · ' + me.server_name : ''}
						</p>
					</div>
				</div>
				<MenuSeparator />
				<MenuItem
					icon={<MonitorSmartphone size={16} />}
					onSelect={() => {
						setSessions(true);
					}}
				>
					{t.access.mySessions}
				</MenuItem>
				<MenuItem
					icon={<KeyRound size={16} />}
					onSelect={() => {
						setPassword(true);
					}}
				>
					{t.nav.password}
				</MenuItem>
				<MenuSeparator />
				<MenuItem
					icon={themeIcons[theme]}
					detail={themeNames[theme]}
					items={THEMES.map((value) => (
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
				>
					{t.nav.theme}
				</MenuItem>
				<MenuItem
					icon={<LanguagesIcon />}
					detail={LOCALES[locale]}
					items={(Object.keys(LOCALES) as Locale[]).map((value) => (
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
				>
					{t.nav.language}
				</MenuItem>
				<MenuSeparator />
				<MenuItem tone="danger" icon={<LogOut size={16} />} onSelect={() => void signOut()}>
					{t.nav.signOut}
				</MenuItem>
			</Menu>
			{sessions ? (
				<Dialog
					open
					onClose={() => {
						setSessions(false);
						trigger.current?.focus({ preventScroll: true });
					}}
					icon={<MonitorSmartphone />}
					tone="accent"
					size="lg"
					title={t.access.mySessions}
					closeLabel={t.common.close}
				>
					<Sessions all={false} />
				</Dialog>
			) : null}
			{password ? (
				<PasswordDialog
					onClose={() => {
						setPassword(false);
						trigger.current?.focus({ preventScroll: true });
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
	const issue = passwordIssue(next);
	const secret = useInputCheck(issue ? t.serverErrors[issue] : undefined);
	// The field the server's answer is about.
	const [wrong, setWrong] = useState<'current' | 'next'>('next');
	const { busy, error, run, setError } = useAction();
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
		<FormDialog
			open={open}
			onClose={onClose}
			edited={!!(current || next)}
			icon={<KeyRound />}
			title={t.nav.password}
			formId={formId}
			busy={busy}
			onCancel={close}
		>
			<form inert={busy} id={formId} className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
				<Field label={t.auth.currentPassword} error={wrong === 'current' ? (error ?? undefined) : undefined}>
					{(control) => (
						<PasswordInput
							{...control}
							labels={pwLabels}
							autoComplete="current-password"
							required
							value={current}
							onChange={(event) => {
								setError(null);
								setCurrent(event.target.value);
							}}
						/>
					)}
				</Field>
				<Field
					label={t.auth.newPassword}
					hint={secret.error ? undefined : t.auth.passwordHint}
					error={secret.error ?? (wrong === 'next' ? (error ?? undefined) : undefined)}
				>
					{(control) => (
						<PasswordInput
							{...control}
							labels={pwLabels}
							{...secret.input}
							autoComplete="new-password"
							required
							minLength={8}
							value={next}
							onChange={(event) => {
								setError(null);
								setNext(event.target.value);
							}}
						/>
					)}
				</Field>
			</form>
		</FormDialog>
	);
}
