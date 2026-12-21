import { Link } from '@tanstack/react-router';
import { Compass, FileVideo, Lock, Tv } from 'lucide-react';
import { ErrorPage, StatusPage, buttonProps } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { ApiError } from '@/lib/api';
import { LoadFailure } from '@/ui/States';

type Resource = 'channel' | 'recording';

export function NotFound({ forbidden = false, resource }: { forbidden?: boolean; resource?: Resource }) {
	const t = useT();
	const e = t.errors;
	const recording = resource === 'recording';
	const Icon = forbidden ? Lock : recording ? FileVideo : resource ? Tv : Compass;
	return (
		<StatusPage
			as="div"
			code={forbidden ? '403' : '404'}
			icon={<Icon />}
			title={forbidden ? e.forbidden : recording ? e.recordingGone : resource ? e.channelGone : e.notFound}
			text={forbidden ? e.forbiddenLead : recording ? e.expired : e.checkLink}
		>
			{recording && !forbidden ? (
				<Link to="/-/library" {...buttonProps({ variant: 'primary' })}>
					{t.library.title}
				</Link>
			) : null}
			<Link to="/" {...buttonProps({ variant: recording && !forbidden ? 'secondary' : 'primary' })}>
				{e.home}
			</Link>
		</StatusPage>
	);
}

export function ResourceError({
	error,
	resource,
	retry,
	busy,
}: {
	error: unknown;
	resource: Resource;
	retry: () => void;
	busy: boolean;
}) {
	const t = useT();
	if (error instanceof ApiError) {
		if (error.status === 403) return <NotFound forbidden />;
		if (error.status === 404 || error.status === 410 || error.code === 'invalid_login')
			return <NotFound resource={resource} />;
	}
	return (
		<LoadFailure full error={error} retry={retry} busy={busy}>
			<Link to="/" {...buttonProps({ variant: 'secondary' })}>
				{t.errors.home}
			</Link>
		</LoadFailure>
	);
}

/** Router failures can include internal URLs and stack details. Keep diagnostics out of the page. */
export function PageError() {
	const t = useT();
	return (
		<ErrorPage
			as="div"
			title={t.errors.crashed}
			text={t.errors.crashHint}
			retryLabel={t.errors.reload}
			onRetry={() => {
				window.location.reload();
			}}
		>
			<a href="/" {...buttonProps({ variant: 'secondary' })}>
				{t.errors.home}
			</a>
		</ErrorPage>
	);
}
