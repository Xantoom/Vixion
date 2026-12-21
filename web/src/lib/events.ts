import type { Alert, LogEntry } from './api';

export type Threshold = 'warning' | 'error' | 'off';
export interface Notices {
	level: Threshold;
	banners: boolean;
	until: number;
}
export const defaults: Notices = { level: 'warning', banners: false, until: 0 };

export function notify(alert: Alert, preferences: Notices, now: number) {
	return (
		preferences.until <= now &&
		preferences.level !== 'off' &&
		(alert.level === 'error' || (alert.level === 'warning' && preferences.level === 'warning'))
	);
}

export function channel(event: LogEntry | Alert) {
	if ('fields' in event) return /(?:^|\s)login="?([\w]+)/i.exec(event.fields)?.[1]?.toLowerCase();
	if (event.kind === 'disk_full') return / of (\w+) stopped/.exec(event.message)?.[1]?.toLowerCase();
	return /^(?:write|crash):(\w+)$/.exec(event.kind)?.[1]?.toLowerCase();
}

const indexed = new WeakMap<LogEntry, string>();
function index(line: LogEntry) {
	let text = indexed.get(line);
	if (text === undefined) {
		text = [line.target, line.message, line.fields].join(' ').toLowerCase();
		indexed.set(line, text);
	}
	return text;
}

export const blank = { search: '', level: '', login: '', source: '', kind: '', minutes: 0 };
export type Filters = typeof blank;

export function predicate(filters: Filters, now: number) {
	const words = filters.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const since = filters.minutes ? now - filters.minutes * 60_000 : 0;
	return (event: LogEntry | Alert, translation = '') => {
		const log = 'at' in event;
		if ((log ? event.at : event.created_at) < since) return false;
		const level = event.level === 'warning' ? 'warn' : event.level;
		if (
			filters.level === 'issues'
				? level !== 'warn' && level !== 'error'
				: filters.level && level !== filters.level
		)
			return false;
		if (filters.login && channel(event) !== filters.login) return false;
		if (
			log
				? filters.source && filters.source !== event.target
				: filters.kind && event.kind.split(':')[0] !== filters.kind
		)
			return false;
		if (!words.length) return true;
		const text = log ? index(event) : [event.kind, event.message, translation].join(' ').toLowerCase();
		return words.every((word) => text.includes(word));
	};
}
