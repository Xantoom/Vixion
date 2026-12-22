import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { t } from '@/i18n';
import { api, type StreamDetail, type Me } from '@/lib/api';
import { saveProgress } from '@/lib/progress';
import { meQuery, useMe } from '@/lib/session';
import { toast } from '@/ui/Toasts';
import type { Clock } from './clock';
import { WatchTime } from './watchTime';

/** Keep fast local checkpoints, and serialize network writes so a late reply cannot rewind playback. */
export function usePlaybackProgress(
	initial: StreamDetail,
	clock: Clock,
	duration: number,
	startAt: number,
	playing: boolean,
	clipOrigin: React.RefObject<number | null>,
) {
	const [meter] = useState(() => new WatchTime());
	useEffect(() => {
		meter.setPlaying(playing, performance.now());
		return () => {
			meter.setPlaying(false, performance.now());
		};
	}, [playing, meter]);
	const previous = useRef(initial.position_ms);
	// The position is remembered every few seconds and on leaving, to start there next time.
	useEffect(() => {
		let saved = clipOrigin.current ?? clock.get();
		return clock.subscribe(() => {
			const time = clipOrigin.current ?? clock.get();
			if (Math.abs(time - saved) < 5) return;
			saved = time;
			saveProgress(initial.id, time, duration, previous.current);
		});
	}, [clock, duration, initial.id, clipOrigin]);
	const client = useQueryClient();
	const owner = useMe().id;
	const length = useRef(duration);
	useEffect(() => {
		length.current = duration;
	}, [duration]);
	const syncNow = useRef<() => void>(() => {});
	useEffect(() => {
		const id = initial.id;
		let sent = startAt;

		let warned = false;
		let pending: Promise<void> | undefined;
		const sync = () => {
			const seconds = clipOrigin.current ?? clock.get();
			if (!Number.isFinite(seconds) || seconds < 0 || client.getQueryData<Me>(meQuery.queryKey)?.id !== owner)
				return;
			if (pending) {
				void pending.then(sync);
				return;
			}
			const watched_ms = meter.take(performance.now()) || undefined;
			const moved = seconds !== sent;
			if (!moved && !watched_ms) return;
			const position_ms = moved ? Math.round(seconds * 1000) : undefined;
			if (moved) {
				sent = seconds;
				saveProgress(id, seconds, length.current, previous.current);
			}
			pending = api
				.patch(`/library/${id}`, { owner, position_ms, watched_ms }, true)
				.then(() => {
					if (position_ms == null) return;
					previous.current = position_ms;
					void client.invalidateQueries({ queryKey: ['library', owner] });
					void client.invalidateQueries({ queryKey: ['channel', initial.streamer_login] });
				})
				.catch(() => {
					if (!moved) return;
					sent = -1;
					if (!warned) {
						toast.error(t().library.local);
						warned = true;
					}
				})
				.finally(() => {
					pending = undefined;
				});
		};
		syncNow.current = sync;
		const timer = setInterval(sync, 30000);
		const hide = () => {
			if (document.hidden) sync();
		};
		document.addEventListener('visibilitychange', hide);
		window.addEventListener('pagehide', sync);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', hide);
			window.removeEventListener('pagehide', sync);
			sync();
			void client.invalidateQueries({ queryKey: ['stream', String(id)], refetchType: 'none' });
		};
	}, [client, meter, clock, clipOrigin, initial.id, initial.streamer_login, startAt, owner]);
	useEffect(() => {
		if (!playing) syncNow.current();
	}, [playing]);
}
