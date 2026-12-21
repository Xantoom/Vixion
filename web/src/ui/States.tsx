import { type LucideIcon, SearchX, ServerCrash, ShieldAlert, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, StatusPage } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { ApiError } from '@/lib/api';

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
	children,
}: {
	error: unknown;
	retry: () => void;
	busy?: boolean;
	full?: boolean;
	children?: ReactNode;
}) {
	const t = useT();
	const status = error instanceof ApiError ? error.status : undefined;
	const lost = status === 0;
	const upstream = error instanceof ApiError && error.code === 'upstream';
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
	const button = (
		<Button variant={full ? 'primary' : 'secondary'} busy={busy} onClick={retry}>
			{t.common.retry}
		</Button>
	);
	if (full)
		return (
			<StatusPage as="div" icon={<Icon />} code={code} title={title} text={hint}>
				{button}
				{children}
			</StatusPage>
		);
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
