import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Brand, Button, Field, PasswordInput, TextField } from 'xantoom-design/react';
import { currentLocale, useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { ApiError, type Me, api } from '@/lib/api';
import { meQuery } from '@/lib/session';
import { LocaleMenu, ThemeButton } from './Shell';

function AuthFrame({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
	return (
		<main className="relative grid min-h-dvh place-items-center px-4 py-16">
			<div className="absolute top-3 right-3 flex items-center gap-1 sm:top-4 sm:right-4">
				<ThemeButton />
				<LocaleMenu />
			</div>
			<div className="x-enter w-full max-w-sm">
				<div className="mb-8 flex flex-col items-center gap-4 text-center">
					<Brand name="vixion" size={44} />
					<div>
						<h1 className="text-heading font-semibold tracking-tight">{title}</h1>
						{lead ? <p className="text-ui text-fg-muted mt-2">{lead}</p> : null}
					</div>
				</div>
				<div className="bg-raised ring-line rounded-md p-6 shadow-sm ring-1">{children}</div>
			</div>
		</main>
	);
}

export function SetupPage() {
	const t = useT();
	const client = useQueryClient();
	const [code, setCode] = useState('');
	const [codeError, setCodeError] = useState<string | null>(null);
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [confirm, setConfirm] = useState('');
	const { busy, error, setError, run } = useAction();

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (password !== confirm) {
			setError(t.auth.mismatch);
			return;
		}
		setCodeError(null);
		await run(
			async () => {
				const me = await api.post<Me>('/setup', { code, username, password, locale: currentLocale() });
				client.setQueryData(meQuery.queryKey, me);
				client.setQueryData(['setup'], { needed: false });
			},
			(caught) => {
				const code = caught instanceof ApiError ? caught.code : '';
				if (code !== 'bad_setup_code' && code !== 'too_many_attempts') return undefined;
				setCodeError(code === 'bad_setup_code' ? t.auth.badSetupCode : t.auth.tooMany);
				return null;
			},
		);
	};

	const pwLabels = { show: t.auth.showPassword, hide: t.auth.hidePassword };

	return (
		<AuthFrame title={t.auth.setupTitle} lead={t.auth.setupLead}>
			<form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
				<TextField
					label={t.auth.setupCode}
					hint={t.auth.setupCodeHint}
					error={codeError ?? undefined}
					autoComplete="off"
					autoCapitalize="characters"
					spellCheck={false}
					required
					autoFocus
					placeholder="XXXX-XXXX"
					className="font-mono uppercase"
					value={code}
					onChange={(event) => {
						setCode(event.target.value);
					}}
				/>
				<TextField
					label={t.auth.username}
					autoComplete="username"
					autoCapitalize="none"
					spellCheck={false}
					required
					value={username}
					onChange={(event) => {
						setUsername(event.target.value);
					}}
				/>
				<Field label={t.auth.password} hint={t.auth.passwordHint}>
					{(control) => (
						<PasswordInput
							{...control}
							labels={pwLabels}
							autoComplete="new-password"
							required
							minLength={8}
							value={password}
							onChange={(event) => {
								setPassword(event.target.value);
							}}
						/>
					)}
				</Field>
				<Field label={t.auth.passwordConfirm} error={error ?? undefined}>
					{(control) => (
						<PasswordInput
							{...control}
							labels={pwLabels}
							autoComplete="new-password"
							required
							value={confirm}
							onChange={(event) => {
								setConfirm(event.target.value);
							}}
						/>
					)}
				</Field>
				<Button type="submit" variant="primary" busy={busy} className="mt-2">
					{t.auth.createAdmin}
				</Button>
			</form>
		</AuthFrame>
	);
}

export function LoginPage() {
	const t = useT();
	const client = useQueryClient();
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const { busy, error, run } = useAction();

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		await run(
			async () => {
				// The answer is who signed in, as `/me` would tell.
				client.setQueryData(meQuery.queryKey, await api.post<Me>('/auth/login', { username, password }));
			},
			(caught) => {
				setPassword('');
				const code = caught instanceof ApiError ? caught.code : '';
				return code === 'bad_credentials'
					? t.auth.wrongPassword
					: code === 'too_many_attempts'
						? t.auth.tooMany
						: undefined;
			},
		);
	};

	const pwLabels = { show: t.auth.showPassword, hide: t.auth.hidePassword };

	return (
		<AuthFrame title={t.auth.loginTitle}>
			<form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
				<TextField
					label={t.auth.username}
					autoComplete="username"
					autoCapitalize="none"
					spellCheck={false}
					required
					autoFocus
					value={username}
					onChange={(event) => {
						setUsername(event.target.value);
					}}
				/>
				<Field label={t.auth.password} error={error ?? undefined}>
					{(control) => (
						<PasswordInput
							{...control}
							labels={pwLabels}
							autoComplete="current-password"
							required
							value={password}
							onChange={(event) => {
								setPassword(event.target.value);
							}}
						/>
					)}
				</Field>
				<Button type="submit" variant="primary" busy={busy} className="mt-2">
					{t.auth.signIn}
				</Button>
			</form>
		</AuthFrame>
	);
}
