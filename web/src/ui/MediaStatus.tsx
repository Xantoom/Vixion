import { Bookmark, Check, Radio } from 'lucide-react';
import { useT } from '@/i18n';
import type { Streamer, StreamSummary } from '@/lib/api';
import { formatClock, formatDateFull, formatQuality, formatRelative } from '@/lib/format';
import { useNow } from '@/lib/now';
import { PicMark } from './Picture';

export function LiveBadge() {
	const t = useT();
	return (
		<span className="x-live gap-1 flex-none tracking-normal">
			<Radio aria-hidden size={14} />
			{t.streamers.live}
		</span>
	);
}

type Captured = Pick<Streamer, 'recording' | 'stopped' | 'monitored'>;
export const captureState = ({ recording, stopped, monitored }: Captured) =>
	recording?.state ?? (!monitored ? 'disabled' : stopped ? 'stopped' : 'paused');

/** On a live picture: how long it has been recorded, running, or in words why it isn't. The tooltip explains it. */
export function CaptureMark({ streamer, at }: { streamer: Captured; /** When this was read. */ at: number }) {
	const t = useT();
	const state = captureState(streamer);
	const { recording } = streamer;
	if (recording && state === 'recording')
		return (
			<PicMark
				tone="live"
				tip={t.streamers.explain.recording}
				detail={formatQuality(recording.height, recording.fps, recording.codec)}
			>
				<span className="rec-dot" aria-hidden />
				{t.streamers.rec} <Running from={at - recording.duration_ms} />
			</PicMark>
		);
	return <PicMark tip={t.streamers.explain[state]}>{recording ? t.streamers[state] : t.streamers.paused}</PicMark>;
}

/** A time that runs, from when it was zero. */
function Running({ from }: { from: number }) {
	const now = useNow(1000);
	return <>{formatClock(Math.max(0, now - from) / 1000)}</>;
}

/** When a recording goes, if that is within two days. */
export function expiresSoon(stream: Pick<StreamSummary, 'keep_forever' | 'expires_at'>, now: number) {
	const at = stream.keep_forever ? null : stream.expires_at;
	return at !== null && at - now <= 48 * 3600_000 ? at : null;
}

type Archive = Pick<StreamSummary, 'keep_forever' | 'expires_at' | 'status'>;
/** On a recording's picture, only what sets it apart: failed, expiring, kept or seen. */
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
	const expires = trashed ? stream.expires_at : expiresSoon(stream, now);
	return (
		<>
			{stream.status === 'failed' ? <PicMark tone="danger">{t.stream.failed}</PicMark> : null}
			{expires === null ? null : (
				<PicMark tone="warning" tip={formatDateFull(expires)}>
					{!trashed && expires <= now
						? t.stream.expired
						: t.stream.expiresIn(formatRelative(expires, now || undefined))}
				</PicMark>
			)}
			{stream.keep_forever && !trashed ? (
				<PicMark tip={t.stream.kept}>
					<Bookmark aria-hidden fill="currentColor" />
					<span className="sr-only">{t.stream.kept}</span>
				</PicMark>
			) : null}
			{finished ? (
				<PicMark>
					<Check aria-hidden />
					{t.library.finished}
				</PicMark>
			) : null}
		</>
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
			className="pic-progress"
			style={{ '--watched': `${value * 100}%` } as React.CSSProperties}
		>
			<span />
		</span>
	);
}
