import { CircleCheck, CircleX, MonitorPlay } from 'lucide-react';
import { useState } from 'react';
import { Button, SettingRow, Settings as SettingsList } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { FORMATS, playable, type Reach, reach } from '@/lib/playbackCheck';

/** Finds out from this very browser why a video wouldn't play: the video port, or the format. */
export function PlaybackCheck({ origin }: { origin: string }) {
	const t = useT().check;
	const [busy, setBusy] = useState(false);
	const [result, setResult] = useState<{ port: Reach; formats: string[] } | null>(null);
	const run = async () => {
		setBusy(true);
		setResult({ port: await reach(origin), formats: playable() });
		setBusy(false);
	};
	return (
		<section className="flex flex-col gap-3">
			<SettingsList title={t.title} level={2}>
				<SettingRow label={t.lead} description={t.hint}>
					{(control) => (
						<Button {...control} busy={busy} onClick={() => void run()}>
							<MonitorPlay />
							{t.run}
						</Button>
					)}
				</SettingRow>
			</SettingsList>
			<div role="status">
				{result ? (
					<ul className="reveal flex flex-col gap-3 text-sm">
						<Outcome
							ok={result.port === 'ok'}
							label={result.port === 'ok' ? t.reached : t.unreached(origin)}
							hint={result.port === 'mixed' ? t.mixed : result.port === 'blocked' ? t.blocked : undefined}
						/>
						{FORMATS.map(({ name }) => {
							const ok = result.formats.includes(name);
							return (
								<Outcome
									key={name}
									ok={ok}
									label={ok ? t.plays(name) : t.cannot(name)}
									hint={ok || name === 'H.264' ? undefined : t.avoid}
								/>
							);
						})}
					</ul>
				) : null}
			</div>
		</section>
	);
}

function Outcome({ ok, label, hint }: { ok: boolean; label: string; hint: string | undefined }) {
	const Icon = ok ? CircleCheck : CircleX;
	return (
		<li className="flex gap-2">
			<Icon size={18} aria-hidden className={`mt-px flex-none ${ok ? 'text-success' : 'text-danger'}`} />
			<span className="min-w-0 [overflow-wrap:anywhere]">
				{label}
				{hint ? <span className="block text-fg-muted">{hint}</span> : null}
			</span>
		</li>
	);
}
