import { onlineManager } from '@tanstack/react-query';
import { WifiOff } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { Spinner as DsSpinner } from 'xantoom-design/react';
import { useT } from '@/i18n';

export function Spinner({ size }: { size?: 'sm' | 'lg' }) {
	const t = useT();
	return <DsSpinner label={t.common.loading} size={size} />;
}

const subscribe = (notify: () => void) => onlineManager.subscribe(notify);
const online = () => onlineManager.isOnline();

/** The design system delays the entire state for fast requests. Offline queries resume on reconnect. */
export function PageLoading({
	label,
	layout = 'panel',
}: {
	label?: string;
	layout?: 'panel' | 'screen' | 'rows' | 'channels' | 'cards';
}) {
	const t = useT();
	const connected = useSyncExternalStore(subscribe, online);
	return (
		<div className={`x-loading ${layout === 'screen' ? 'min-h-[80dvh]' : ''}`} role="status">
			<div className="flex flex-col items-center gap-3 text-sm text-fg-muted w-full">
				{connected ? (
					<>
						{layout === 'cards' ? (
							<div aria-hidden className="channels w-full">
								{[0, 1, 2, 3, 4, 5].map((n) => (
									<span key={n} className="x-skeleton aspect-[17/10] w-full rounded-lg" />
								))}
							</div>
						) : layout === 'channels' ? (
							<div aria-hidden className="grid w-full gap-4 sm:grid-cols-2">
								{[0, 1].map((n) => (
									<span key={n} className="x-skeleton aspect-video w-full rounded-md" />
								))}
							</div>
						) : layout === 'rows' ? (
							<div aria-hidden className="flex flex-col w-full">
								{[0, 1, 2].map((n) => (
									<div key={n} className="flex gap-4 items-center border-b border-line py-4">
										<span className="x-skeleton shrink-0 aspect-video w-28 sm:w-44" />
										<div className="flex flex-1 flex-col gap-2">
											<span className={`x-skeleton ${n === 1 ? 'w-2/3' : 'w-1/2'}`} />
											<span className="x-skeleton w-1/3 text-md" />
										</div>
									</div>
								))}
							</div>
						) : (
							<span className="x-spinner" data-size="lg" aria-hidden />
						)}
						<span>{label ?? t.common.loading}</span>
					</>
				) : (
					<>
						<WifiOff aria-hidden />
						<span>{t.errors.waiting}</span>
					</>
				)}
			</div>
		</div>
	);
}
