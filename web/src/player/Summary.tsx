import { ClipboardList } from 'lucide-react';
import { useT } from '@/i18n';
import type { StreamDetail } from '@/lib/api';
import { formatBytes, formatDuration, formatNumber } from '@/lib/format';
import { categories } from './moments';

/** What a finished recording amounts to, beyond its title and length. */
export function Summary({ stream, chatters }: { stream: StreamDetail; chatters: number | undefined }) {
	const t = useT().moments;
	const missing = stream.cuts.reduce((sum, [, ms]) => sum + ms, 0);
	const played = categories(stream.chapters, stream.duration_ms);
	return (
		<section className="x-stack" data-gap="2">
			<h3 className="text-sm flex items-center gap-2">
				<ClipboardList size={16} />
				{t.summary}
			</h3>
			<dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm x-tabular [&_dd]:text-end">
				{chatters ? (
					<>
						<dt className="text-fg-muted">{t.chatters}</dt>
						<dd>{formatNumber(chatters)}</dd>
					</>
				) : null}
				<dt className="text-fg-muted">{t.size}</dt>
				<dd>{formatBytes(stream.size_bytes)}</dd>
				{missing >= 1000 ? (
					<>
						<dt className="text-fg-muted">{t.missing}</dt>
						<dd>{formatDuration(missing)}</dd>
					</>
				) : null}
				{played.length > 1
					? played.map(([name, ms]) => (
							<div key={name} className="contents">
								<dt className="text-fg-muted [overflow-wrap:anywhere]">{name}</dt>
								<dd>{formatDuration(ms)}</dd>
							</div>
						))
					: null}
			</dl>
		</section>
	);
}
