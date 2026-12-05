import { Link } from '@tanstack/react-router';
import { Compass, Lock } from 'lucide-react';
import { ErrorPage, StatusPage } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { buttonProps } from '@/ui/Button';

export function NotFound({ forbidden = false }: { forbidden?: boolean }) {
	const t = useT();
	const Icon = forbidden ? Lock : Compass;
	return (
		<StatusPage
			as="div"
			code={forbidden ? '403' : '404'}
			icon={<Icon size={28} />}
			title={forbidden ? t.errors.forbidden : t.errors.notFound}
			text={forbidden ? t.errors.forbiddenLead : undefined}
		>
			<Link to="/" {...buttonProps('accent')}>
				{t.errors.home}
			</Link>
		</StatusPage>
	);
}

/** What a page shows when it fails to draw: a way to try again, never a blank screen. */
export function PageError({ error }: { error: unknown }) {
	const t = useT();
	const message = error instanceof Error && error.message ? error.message : undefined;
	return (
		<ErrorPage
			as="div"
			title={t.errors.crashed}
			text={message ? <span className="font-mono break-words">{message}</span> : undefined}
			retryLabel={t.errors.reload}
			onRetry={() => {
				window.location.reload();
			}}
		/>
	);
}
