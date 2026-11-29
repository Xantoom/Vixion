import { Loading, Spinner as DsSpinner } from 'xantoom-design/react';
import { useT } from '@/i18n';

/** The design system's spinner, announced as loading; `lg` where it fills a frame (the player). */
export function Spinner({ size }: { size?: 'sm' | 'lg' }) {
	const t = useT();
	return <DsSpinner label={t.common.loading} size={size} />;
}

/** Fills a page while it loads, after a beat: quick answers never flash it (the design system's loading state). */
export function PageLoading() {
	const t = useT();
	return <Loading label={t.common.loading} />;
}
