import { CircleDot, CirclePause, CircleStop, Hourglass, Radio, SkipForward, VideoOff } from 'lucide-react';
import { useT } from '@/i18n';
import type { Streamer, StreamSummary } from '@/lib/api';
import { formatBytes, formatClock, formatDateTime, formatQuality } from '@/lib/format';
import { TileMark } from './StreamTile';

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

type Captured = Pick<Streamer, 'recording' | 'stopped' | 'monitored'>;
export const captureState = ({ recording, stopped, monitored }: Captured) =>
	recording?.state ?? (!monitored ? 'disabled' : stopped ? 'stopped' : 'paused');

/** On a live picture: how long it has been recorded, or in words why it isn't. The tooltip explains it. */
export function CaptureMark({ streamer }: { streamer: Captured }) {
	const t = useT();
	const state = captureState(streamer);
	const { recording } = streamer;
	if (recording && state === 'recording') {
		const quality = formatQuality(recording.height, recording.fps, recording.codec);
		return (
			<TileMark
				end
				tip={t.streamers.explain.recording}
				detail={[quality, formatBytes(recording.bytes)].filter(Boolean).join(', ')}
			>
				<CircleDot aria-hidden data-tone="success" />
				<span className="tile-mark-words">{t.streamers.recording} </span>
				{formatClock(recording.duration_ms / 1000)}
			</TileMark>
		);
	}
	return (
		<TileMark end tip={t.streamers.explain[state]}>
			{recording ? t.streamers[state] : t.streamers.paused}
		</TileMark>
	);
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
/** What sets a recording apart, in words under it: failed, expiring, kept or seen. */
export function RecordingFlags({
	stream,
	finished,
	now,
	trashed = false,
}: {
	stream: Archive;
	finished: boolean;
	now: number;
	/** It has its own last day there. */
	trashed?: boolean;
}) {
	const t = useT();
	if (stream.status === 'recording') return null;
	const expires = trashed ? null : expiresSoon(stream, now);
	const flags: [string, string][] = [];
	if (stream.status === 'failed') flags.push(['danger', t.stream.failed]);
	if (trashed && stream.expires_at) flags.push(['warning', t.trash.until(formatDateTime(stream.expires_at))]);
	if (expires !== null)
		flags.push(['warning', expires <= now ? t.stream.expired : t.stream.expires(formatDateTime(expires))]);
	if (stream.keep_forever && !trashed) flags.push(['muted', t.stream.kept]);
	if (finished) flags.push(['muted', t.library.finished]);
	if (!flags.length) return null;
	return (
		<p className="tile-flags">
			{flags.map(([tone, words]) => (
				<span key={words} data-tone={tone}>
					{words}
				</span>
			))}
		</p>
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
