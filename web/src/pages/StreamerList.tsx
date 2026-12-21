import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Switch, useConfirm } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { api, type Streamer } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { streamersQuery } from '@/lib/queries';
import { useCan } from '@/lib/session';
import { shortTitle } from '@/lib/streamTitle';
import { Avatar } from '@/ui/Avatar';
import { captureState } from '@/ui/MediaStatus';

/** Every streamer of the app, those whose broadcasts are recorded apart from the others. */
export function StreamerList({ streamers }: { streamers: Streamer[] }) {
	const t = useT();
	const groups = [
		[t.streamers.recordingOn, streamers.filter((streamer) => streamer.monitored)],
		[t.streamers.recordingOff, streamers.filter((streamer) => !streamer.monitored)],
	] as const;
	return (
		<div className="streamer-groups">
			{groups.map(([title, members]) =>
				members.length > 0 ? (
					<section key={title}>
						<h2 className="wall-title">
							{title} <span className="x-tabular font-regular text-fg-muted">{members.length}</span>
						</h2>
						<ul>
							{members.map((streamer) => (
								<StreamerRow key={streamer.id} streamer={streamer} />
							))}
						</ul>
					</section>
				) : null,
			)}
		</div>
	);
}

function StreamerRow({ streamer }: { streamer: Streamer }) {
	const t = useT();
	const { live, last_stream_at: last } = streamer;
	return (
		<li className="streamer-row">
			<Link
				to="/$login"
				params={{ login: streamer.login }}
				className="streamer-link"
				data-tip={live ? shortTitle(live.title ?? '') || streamer.display_name : undefined}
				data-tip-sub={live ? t.streamers.explain[captureState(streamer)] : undefined}
			>
				<Avatar src={streamer.avatar_url} name={streamer.display_name} size={56} live={live !== null} />
				<span className="min-w-0">
					<span className="tile-name block">{streamer.display_name}</span>
					{streamer.recording ? (
						<span className="block truncate text-success">{t.streamers[streamer.recording.state]}</span>
					) : (
						<span className="block truncate text-fg-muted">
							{live
								? streamer.stopped && streamer.monitored
									? t.streamers.stopped
									: live.game
								: last
									? t.channel.lastLive(formatRelative(last))
									: t.channel.notWatched}
						</span>
					)}
				</span>
			</Link>
			<RecordingSwitch streamer={streamer} />
		</li>
	);
}

/** Turns the recording of a streamer's broadcasts on or off, for those who may. */
function RecordingSwitch({ streamer }: { streamer: Streamer }) {
	const t = useT();
	const client = useQueryClient();
	const canManage = useCan('streamers.manage');
	const [dialog, ask] = useConfirm();
	const { run, busy } = useAction('toast');
	/** What was just chosen, until the list says so too. */
	const [chosen, setChosen] = useState<boolean | null>(null);
	if (!canManage) return null;

	const change = async (monitored: boolean) => {
		if (
			!monitored &&
			streamer.recording &&
			!(await ask({
				title: t.streamers.offTitle(streamer.display_name),
				description: t.streamers.offBody,
				confirm: t.streamers.offAction,
				cancel: t.common.cancel,
				tone: 'danger',
			}))
		)
			return;
		setChosen(monitored);
		await run(async () => {
			await api.patch(`/streamers/${streamer.id}`, { monitored });
			await Promise.all([
				client.invalidateQueries({ queryKey: ['channel'] }),
				client.invalidateQueries({ queryKey: streamersQuery.queryKey }),
			]);
		});
		setChosen(null);
	};
	const label = t.streamers.recordEach(streamer.display_name);
	return (
		<>
			<Switch
				aria-label={label}
				data-tip={label}
				checked={chosen ?? streamer.monitored}
				disabled={busy}
				onChange={(monitored) => void change(monitored)}
			/>
			{dialog}
		</>
	);
}
