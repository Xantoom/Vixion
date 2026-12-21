import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Copy, Server } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Brand, Button, Field, IconButton, PasswordInput, TextField } from 'xantoom-design/react';
import broadcast from '@/assets/broadcast.svg';
import { currentLocale, useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { ApiError, type Me, api } from '@/lib/api';
import { meQuery } from '@/lib/session';
import { setupIssue, type SetupIssue } from '@/lib/setup';
import { toast } from '@/ui/Toasts';
import { LocaleMenu, ThemeButton } from './Shell';

function Command({ text }: { text: string }) {
	const t = useT().auth;
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(text);
			toast.ok(t.copied);
		} catch {
			toast.error(t.manualCopy);
		}
	};
	return (
		<div className="flex items-center gap-2 rounded-sm bg-raised ps-3 pe-1 py-1 ring-1 ring-line">
			<code dir="ltr" className="min-w-0 flex-1 select-all text-sm text-fg [overflow-wrap:anywhere]">
				{text}
			</code>
			<IconButton label={t.copy} onClick={() => void copy()}>
				<Copy size={16} />
			</IconButton>
		</div>
	);
}

function CodeHelp() {
	const t = useT().auth;
	return (
		<div className="text-sm text-fg-muted flex flex-col gap-2">
			<p>
				{t.setupCodeHint} {t.docker}
			</p>
			<Command text="docker logs vixion" />
		</div>
	);
}

function Recovery() {
	const t = useT().auth;
	return (
		<details className="text-sm">
			<summary className="w-fit font-medium text-accent cursor-pointer rounded-sm py-3 hover:underline">
				{t.forgot}
			</summary>
			<div className="flex flex-col gap-3 text-fg-muted">
				<p>{t.recovery}</p>
				<Command text={'vixion reset-password ' + t.userPlaceholder} />
				<p>{t.docker}</p>
				<Command text={'docker exec -it vixion vixion reset-password ' + t.userPlaceholder} />
			</div>
		</details>
	);
}

export function AccessHeader() {
	return (
		<header className="x-site-header" data-x-pinned>
			<div className="x-container">
				<div className="x-site-name">
					<Brand name="vixion" size={30} />
					<span translate="no">Vixion</span>
				</div>
				<div data-end="">
					<LocaleMenu signedIn={false} />
					<ThemeButton />
				</div>
			</div>
		</header>
	);
}

export function SetupPage() {
	return <AccessPage setup />;
}

export function LoginPage() {
	return <AccessPage setup={false} />;
}

type Issue = SetupIssue | 'bad_setup_code' | 'bad_credentials';
const fields = {
	code: 'code',
	bad_setup_code: 'code',
	username: 'username',
	weak_password: 'password',
	long_password: 'password',
	mismatch: 'confirm',
	bad_credentials: 'password',
} as const;

function AccessPage({ setup }: { setup: boolean }) {
	const t = useT();
	const a = t.auth;
	const title = setup ? a.setupTitle : a.loginTitle;
	const client = useQueryClient();
	const { busy, error, setError, run } = useAction();
	const [issue, setIssue] = useState<Issue | null>(null);
	const firstInput = useRef<HTMLInputElement>(null);
	useEffect(() => {
		// Leave the keyboard closed on touch screens so setup instructions remain visible.
		if (window.matchMedia('(pointer: fine)').matches && document.activeElement === document.body) {
			firstInput.current?.focus({ preventScroll: true });
		}
	}, []);
	const pwLabels = { show: a.showPassword, hide: a.hidePassword };
	useEffect(() => {
		document.title = title + ' · Vixion';
	}, [title]);
	const messages = {
		code: a.codeLength,
		bad_setup_code: a.badSetupCode,
		username: t.serverErrors.invalid_username,
		weak_password: a.passwordHint,
		long_password: t.serverErrors.long_password,
		mismatch: a.mismatch,
		bad_credentials: a.wrongPassword,
	};
	const problem = (field: string) => (issue && fields[issue] === field ? messages[issue] : undefined);

	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (busy) return;
		const form = event.currentTarget;
		const value = (name: string) => {
			const input = form.elements.namedItem(name);
			return input instanceof HTMLInputElement ? input.value : '';
		};
		const username = value('username').trim();
		const password = value('password');
		const code = value('code');
		const invalid = (reason: Issue) => {
			setIssue(reason);
			const input = form.elements.namedItem(fields[reason]);
			if (input instanceof HTMLInputElement) {
				input.focus();
				input.select();
			}
		};
		setIssue(null);
		setError(null);
		if (setup) {
			const reason = setupIssue(code, username, password, value('confirm'));
			if (reason) {
				invalid(reason);
				return;
			}
		}
		await run(
			async () => {
				const me = setup
					? await api.post<Me>('/setup', { code, username, password, locale: currentLocale() })
					: await api.post<Me>('/auth/login', { username, password });
				if (!setup) {
					// A previous account may have timed out without explicitly signing out.
					client.removeQueries({
						predicate: (query) =>
							[
								'stream',
								'channel',
								'library',
								'alerts',
								'sessions',
								'audit',
								'roles',
								'users',
								'settings',
								'history-stats',
								'stats',
								'moments',
								'chat-search',
							].includes(String(query.queryKey[0])),
					});
				}
				client.setQueryData(meQuery.queryKey, me);
				if (setup) client.setQueryData(['setup'], { needed: false });
			},
			(caught) => {
				if (!(caught instanceof ApiError)) return undefined;
				switch (caught.code) {
					case 'bad_credentials': {
						const input = form.elements.namedItem('password');
						if (input instanceof HTMLInputElement) input.value = '';
						invalid('bad_credentials');
						return null;
					}
					case 'already_set_up':
						client.setQueryData(['setup'], { needed: false });
						return null;
					case 'bad_setup_code':
						// Another browser may have created the first account while this form was open.
						void api
							.get<{ needed: boolean }>('/setup')
							.then((status) => {
								if (!status.needed) client.setQueryData(['setup'], status);
							})
							.catch(() => undefined);
						invalid('bad_setup_code');
						return null;
					case 'weak_password':
					case 'long_password':
						invalid(caught.code);
						return null;
					case 'invalid_username':
						invalid('username');
						return null;
					case 'too_many_attempts':
						return a.tooMany;
					default:
						return undefined;
				}
			},
		);
	};

	return (
		<div className="flex min-h-dvh flex-col">
			<AccessHeader />
			<main
				id="main"
				className="mx-auto my-auto grid w-full max-w-[70rem] grid-cols-[minmax(0,1fr)] items-center gap-6 px-4 py-6 sm:px-6 sm:py-10 md:grid-cols-[minmax(0,1.25fr)_minmax(20rem,1fr)] md:gap-10 lg:gap-16"
			>
				<img
					src={broadcast}
					alt=""
					width="640"
					height="560"
					className={`w-full rounded-md object-cover md:h-auto ${setup ? 'max-md:hidden' : 'max-md:h-32 max-md:max-w-sm max-md:justify-self-center max-md:object-[center_55%]'}`}
				/>
				<div className="w-full max-w-sm min-w-0 justify-self-center">
					<div className="flex gap-2 items-center text-sm text-fg-muted mb-3">
						<Server size={16} className="shrink-0" />
						<bdi className="font-mono [overflow-wrap:anywhere]">{window.location.host}</bdi>
					</div>
					<h1 className="page-title">{title}</h1>
					<p className="text-md text-fg-muted mt-2">{setup ? a.setupLead : a.loginLead}</p>
					<form
						onSubmit={(event) => void submit(event)}
						onInput={(event) => {
							const name = event.target instanceof HTMLInputElement ? event.target.name : '';
							if (
								issue &&
								(fields[issue] === name ||
									issue === 'bad_credentials' ||
									(issue === 'mismatch' && name === 'password'))
							)
								setIssue(null);
							if (error) setError(null);
						}}
						className="mt-6 flex flex-col gap-4"
					>
						{setup ? (
							<div className="flex flex-col gap-3">
								<CodeHelp />
								<TextField
									ref={firstInput}
									name="code"
									label={a.setupCode}
									autoComplete="off"
									autoCapitalize="characters"
									spellCheck={false}
									required
									placeholder="XXXX-XXXX"
									className="[&_input]:font-mono [&_input]:uppercase"
									error={problem('code')}
									readOnly={busy}
								/>
							</div>
						) : null}
						<TextField
							ref={setup ? undefined : firstInput}
							name="username"
							label={a.username}
							autoComplete="username"
							autoCapitalize="none"
							spellCheck={false}
							required
							hint={setup && !problem('username') ? t.serverErrors.invalid_username : undefined}
							error={problem('username')}
							readOnly={busy}
						/>
						<Field
							label={a.password}
							hint={setup && !problem('password') ? a.passwordHint : undefined}
							error={problem('password')}
							required
						>
							{(control) => (
								<PasswordInput
									{...control}
									name="password"
									labels={pwLabels}
									autoComplete={setup ? 'new-password' : 'current-password'}
									readOnly={busy}
								/>
							)}
						</Field>
						{setup ? (
							<Field label={a.passwordConfirm} error={problem('confirm')} required>
								{(control) => (
									<PasswordInput
										{...control}
										name="confirm"
										labels={pwLabels}
										autoComplete="new-password"
										readOnly={busy}
									/>
								)}
							</Field>
						) : null}
						<div role="alert" className={error ? 'text-sm text-danger' : 'sr-only'}>
							{error ?? (issue ? messages[issue] : null)}
						</div>
						<Button type="submit" variant="primary" busy={busy} className="mt-2">
							{setup ? a.createAdmin : a.signIn}
							<ArrowRight size={18} />
						</Button>
					</form>
					{!setup ? (
						<div className="mt-3">
							<Recovery />
						</div>
					) : null}
				</div>
			</main>
		</div>
	);
}
