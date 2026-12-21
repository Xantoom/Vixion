import { useEffect, useRef, useState } from 'react';
import { type LogEntry, api } from '@/lib/api';

const MAX_LINES = 2000;
export function useLogFeed() {
	const [lines, setLines] = useState<LogEntry[]>([]);
	const [paused, setPaused] = useState(false);
	const [connected, setConnected] = useState(false);
	const [waiting, setWaiting] = useState(0);
	const pausedRef = useRef(paused);
	const held = useRef<LogEntry[]>([]);
	const [loading, setLoading] = useState(true);
	const [failure, setFailure] = useState(false);
	const [attempt, retry] = useState(0);

	useEffect(() => {
		pausedRef.current = paused;
	}, [paused]);

	useEffect(() => {
		let source: EventSource | null = null;
		let cancelled = false;
		// Lines arriving together (a burst of logs) are added together, once per frame.
		let queued: LogEntry[] = [];
		let frame = 0;
		const flush = () => {
			frame = 0;
			const entries = queued;
			queued = [];
			if (pausedRef.current) {
				held.current = [...held.current, ...entries].slice(-MAX_LINES);
				setWaiting(held.current.length);
				return;
			}
			setLines((current) => [...current, ...entries].slice(-MAX_LINES));
		};
		const push = (entry: LogEntry) => {
			queued.push(entry);
			// A hidden tab draws no frames: what waits is kept to what the console would show.
			if (queued.length > MAX_LINES) queued = queued.slice(-MAX_LINES);
			if (frame === 0) frame = requestAnimationFrame(flush);
		};
		api.get<LogEntry[]>('/logs')
			.then((recent) => {
				if (cancelled) return;
				setLoading(false);
				setLines(recent.slice(-MAX_LINES));
				source = new EventSource('/api/logs/live', { withCredentials: true });
				source.onopen = () => {
					setConnected(true);
				};
				source.onerror = () => {
					setConnected(false);
				};
				source.onmessage = (event: MessageEvent<string>) => {
					try {
						push(JSON.parse(event.data) as LogEntry);
					} catch {
						// A line that isn't JSON is skipped.
					}
				};
			})
			.catch(() => {
				if (!cancelled) {
					setFailure(true);
					setLoading(false);
				}
			});
		return () => {
			cancelled = true;
			cancelAnimationFrame(frame);
			source?.close();
		};
	}, [attempt]);

	useEffect(() => {
		if (!paused && held.current.length > 0) {
			const entries = held.current;
			held.current = [];
			setWaiting(0);
			setLines((current) => [...current, ...entries].slice(-MAX_LINES));
		}
	}, [paused]);

	return {
		lines,
		paused,
		waiting,
		connected,
		failure,
		loading,
		retry: () => {
			setFailure(false);
			setLoading(true);
			retry((n) => n + 1);
		},
		toggle: () => {
			setPaused((value) => !value);
		},
		clear: () => {
			setLines([]);
		},
	};
}
