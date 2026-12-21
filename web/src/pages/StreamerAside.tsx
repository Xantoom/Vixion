import { Link } from '@tanstack/react-router';
import { useT } from '@/i18n';
import type { Streamer } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { shortTitle } from '@/lib/streamTitle';
import { Avatar } from '@/ui/Avatar';
import { captureState } from '@/ui/MediaStatus';

/** Every streamer of the app and what happens to their broadcasts. Recording is turned on and off on their page. */
export function StreamerAside({ on, off }: { on: Streamer[]; off: Streamer[] }) {
	const t = useT();
	return (
		<nav className="streamer-aside" aria-label={t.streamers.title}>
			{(
				[
					[t.streamers.recordingOn, on],
					[t.streamers.recordingOff, off],
				] as const
			).map(([title, streamers]) =>
				streamers.length > 0 ? (
					<section key={title}>
						<h2 className="wall-title">{title}</h2>
						<ul>
							{streamers.map((streamer) => (
								<li key={streamer.id}>
									<StreamerLink streamer={streamer} />
								</li>
							))}
						</ul>
					</section>
				) : null,
			)}
		</nav>
	);
}

function StreamerLink({ streamer }: { streamer: Streamer }) {
	const t = useT();
	const { live, last_stream_at: last, recording, monitored } = streamer;
	const state = captureState(streamer);
	return (
		<Link
			to="/$login"
			params={{ login: streamer.login }}
			className="streamer-link"
			data-tip={live ? shortTitle(live.title ?? '') || streamer.display_name : undefined}
			data-tip-sub={live ? t.streamers.explain[state] : undefined}
		>
			<Avatar src={streamer.avatar_url} name={streamer.display_name} size={48} live={live !== null} />
			<span className="streamer-words">
				<span className="tile-name">{streamer.display_name}</span>
				<span className={recording ? 'text-success' : 'text-fg-muted'}>
					{recording
						? t.streamers[recording.state === 'waiting' ? 'waiting' : 'recording']
						: live && monitored
							? t.streamers[state]
							: live
								? (live.game ?? t.streamers.live)
								: last
									? formatRelative(last)
									: t.streamers.neverLive}
				</span>
			</span>
		</Link>
	);
}
