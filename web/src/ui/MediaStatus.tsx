import {
	BookmarkCheck,
	CircleCheck,
	CircleDot,
	CirclePause,
	CircleStop,
	ClockAlert,
	Hourglass,
	Radio,
	SkipForward,
	TriangleAlert,
	VideoOff,
} from 'lucide-react';
import { useT } from '@/i18n';
import type { Streamer, StreamSummary } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

export function LiveBadge() {
	const t = useT();
	return (
		<span className="x-live gap-1 flex-none tracking-normal">
			<Radio aria-hidden size={14} />
			{t.streamers.live}
		</span>
	);
}

// A channel can stay on air after capture has been stopped.
const capture = {
	recording: [CircleDot, 'success'],
	waiting: [Hourglass, 'info'],
	ad: [SkipForward, 'warning'],
	stopped: [CircleStop, 'warning'],
	disabled: [CirclePause, undefined],
	paused: [VideoOff, undefined],
} as const;

export function CaptureBadge({ streamer }: { streamer: Pick<Streamer, 'recording' | 'stopped' | 'monitored'> }) {
	const state =
		streamer.recording?.state ?? (streamer.stopped ? 'stopped' : streamer.monitored ? 'paused' : 'disabled');
	return <RecordingBadge state={state} />;
}

export function RecordingBadge({ state }: { state: keyof typeof capture }) {
	const t = useT();
	const [Icon, tone] = capture[state];
	return (
		<span className="x-badge" data-tone={tone}>
			<Icon aria-hidden />
			{t.streamers[state]}
		</span>
	);
}

/** When a recording goes, if that is within two days. */
export function expiresSoon(stream: Pick<StreamSummary, 'keep_forever' | 'expires_at'>, now: number) {
	const at = stream.keep_forever ? null : stream.expires_at;
	return at !== null && at - now <= 48 * 3600_000 ? at : null;
}

type Archive = Pick<StreamSummary, 'keep_forever' | 'expires_at' | 'status'>;
export function ArchiveBadges({ stream, finished, now }: { stream: Archive; finished: boolean; now: number }) {
	const t = useT();
	if (stream.status === 'recording') return null;
	const expires = expiresSoon(stream, now);
	const failed = stream.status === 'failed';
	if (!stream.keep_forever && expires === null && !finished && !failed) return null;
	return (
		<span className="archive-flags flex flex-wrap gap-1.5">
			{failed ? (
				<span className="x-badge" data-tone="danger">
					<TriangleAlert aria-hidden />
					{t.stream.failed}
				</span>
			) : null}
			{stream.keep_forever ? (
				<span className="x-badge" data-tone="accent">
					<BookmarkCheck aria-hidden />
					{t.stream.kept}
				</span>
			) : null}
			{expires !== null ? (
				<span className="x-badge" data-tone="warning">
					<ClockAlert aria-hidden />
					{expires <= now ? t.stream.expired : t.stream.expires(formatDateTime(expires))}
				</span>
			) : null}
			{finished ? (
				<span className="x-badge" data-tone="success">
					<CircleCheck aria-hidden />
					{t.library.finished}
				</span>
			) : null}
		</span>
	);
}

export function WatchProgress({ value }: { value: number | null }) {
	const t = useT();
	if (!value) return null;
	return (
		<span
			role="progressbar"
			aria-label={t.library.progress}
			aria-valuenow={Math.round(value * 100)}
			className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-black/70"
		>
			<span className="block h-full bg-accent-fill" style={{ width: `${value * 100}%` }} />
		</span>
	);
}
