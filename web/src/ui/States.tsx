import { onlineManager } from '@tanstack/react-query';
import { type LucideIcon, RefreshCw, SearchX, Server, ServerCrash, ShieldAlert, WifiOff } from 'lucide-react';
import { type ReactNode, useEffect, useSyncExternalStore } from 'react';
import { Brand, Button } from '@/components/ui';
import { useT } from '@/i18n';
import { ApiError } from '@/lib/api';

const subscribeOnline = (notify: () => void) => onlineManager.subscribe(notify);
const isOnline = () => onlineManager.isOnline();

function currentHost(): string {
	return typeof window === 'undefined' ? '' : window.location.host;
}

export function StartupScreen({ label }: { label?: string }) {
	const t = useT();
	const connected = useSyncExternalStore(subscribeOnline, isOnline);
	const host = currentHost();
	return (
		<div
			role="status"
			aria-live="polite"
			className="flex min-h-[calc(100dvh-4rem)] flex-col items-center justify-center px-6 py-12 text-center"
		>
			<div className="flex size-16 items-center justify-center rounded-2xl border border-line bg-raised shadow-sm">
				<Brand name="vixion" size={38} />
			</div>
			{host ? (
				<p className="mt-5 inline-flex items-center gap-1.5 font-mono text-xs text-fg-muted">
					<Server size={13} aria-hidden="true" />
					<span dir="ltr">{host}</span>
				</p>
			) : null}
			<h1 className="mt-2 text-xl font-semibold tracking-tight text-fg">{t.states.connectingTitle}</h1>
			<p className="mt-1.5 max-w-sm text-sm text-fg-muted">
				{connected ? (label ?? t.states.startup) : t.errors.waiting}
			</p>
			{connected ? (
				<div aria-hidden="true" className="mt-6 h-1 w-40 overflow-hidden rounded-full bg-sunken-strong">
					<div className="vixion-indeterminate h-full w-1/2 rounded-full bg-[var(--x-fill)]" />
				</div>
			) : (
				<div className="mt-5 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-fg-muted">
					<WifiOff size={14} aria-hidden="true" />
					<span>{t.errors.unreachable}</span>
				</div>
			)}
		</div>
	);
}

export function EmptyState({
	icon: Icon = SearchX,
	title,
	hint,
	children,
}: {
	icon?: LucideIcon;
	title: string;
	hint?: string;
	children?: ReactNode;
}) {
	return (
		<div className="x-empty" role="status">
			<Icon aria-hidden />
			<h2>{title}</h2>
			{hint ? <p>{hint}</p> : null}
			{children}
		</div>
	);
}

export function NoMatches({ reset, title }: { reset: () => void; title?: string }) {
	const t = useT();
	return (
		<EmptyState title={title ?? t.access.none}>
			<Button onClick={reset}>{t.channel.resetFilters}</Button>
		</EmptyState>
	);
}

/** Retry just the failed request, leaving filters and other parts of the page alone. */
export function LoadFailure({
	error,
	retry,
	busy,
	full = false,
	autoRetry = false,
	children,
}: {
	error: unknown;
	retry: () => void;
	busy?: boolean;
	full?: boolean;
	autoRetry?: boolean;
	children?: ReactNode;
}) {
	const t = useT();
	const status = error instanceof ApiError ? error.status : undefined;
	const upstream = error instanceof ApiError && error.code === 'upstream';
	const lost = status === 0 || (!upstream && (status === 502 || status === 503 || status === 504));
	const denied = status === 403;
	const Icon = lost ? WifiOff : denied ? ShieldAlert : ServerCrash;
	const title = lost
		? t.errors.unreachable
		: denied
			? t.errors.forbidden
			: upstream
				? t.serverErrors.upstream
				: t.errors.load;
	const hint = lost
		? t.errors.connection
		: denied
			? t.errors.forbiddenLead
			: status === 429
				? t.errors.limited
				: t.errors.tryLater;
	const code = status ? String(status) : undefined;

	useEffect(() => {
		if (!autoRetry || !lost) return undefined;
		const timer = window.setInterval(() => {
			if (!busy && document.visibilityState === 'visible') retry();
		}, 5000);
		return () => {
			window.clearInterval(timer);
		};
	}, [autoRetry, lost, busy, retry]);

	const button = (
		<Button variant={full ? 'primary' : 'secondary'} busy={busy} onClick={retry}>
			{full ? <RefreshCw size={15} aria-hidden="true" /> : null}
			{t.common.retry}
		</Button>
	);
	if (full) {
		const host = currentHost();
		return (
			<div
				role="alert"
				className="flex min-h-[calc(100dvh-4rem)] flex-col items-center justify-center px-6 py-12 text-center"
			>
				<div
					className={`flex size-16 items-center justify-center rounded-2xl border border-line bg-raised shadow-sm ${
						denied || (!lost && !upstream) ? 'text-danger' : 'text-fg-muted'
					}`}
				>
					<Icon size={26} aria-hidden="true" />
				</div>
				{host || code ? (
					<p className="mt-5 inline-flex items-center gap-1.5 font-mono text-xs text-fg-muted">
						<Server size={13} aria-hidden="true" />
						{host ? <span dir="ltr">{host}</span> : null}
						{code ? <span>{host ? `· ${code}` : code}</span> : null}
					</p>
				) : null}
				<h1 className="mt-2 text-2xl font-semibold tracking-tight text-fg">{title}</h1>
				<p className="mt-2 max-w-md text-sm leading-relaxed text-fg-muted">{hint}</p>
				<div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
					{button}
					{children}
				</div>
				{autoRetry && lost ? (
					<p className="mt-4 inline-flex items-center gap-2 text-xs text-fg-faint">
						<span className="size-1.5 rounded-full bg-accent animate-pulse" aria-hidden="true" />
						<span>{t.errors.reconnecting}</span>
					</p>
				) : null}
			</div>
		);
	}
	return (
		<div className="x-empty" role="alert">
			<Icon aria-hidden />
			<h2>{title}</h2>
			<p>
				{hint}
				{code ? ' · ' + code : ''}
			</p>
			{button}
		</div>
	);
}
