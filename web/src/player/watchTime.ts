/** Elapsed wall time, independent of the playhead, seeks and playback speed. */
export class WatchTime {
	private since: number | null = null;
	private elapsed = 0;

	setPlaying(playing: boolean, now: number) {
		if (this.since !== null) this.elapsed += Math.max(0, now - this.since);
		this.since = playing ? now : null;
	}

	take(now: number) {
		this.setPlaying(this.since !== null, now);
		// Background tabs can suspend the 30-second timer for hours.
		const ms = Math.min(Math.floor(this.elapsed), 60_000);
		this.elapsed = 0;
		return ms;
	}
}
