export interface ChannelDay {
	hour: number;
	day: number;
	id: number;
	game: string | null;
	streams: number;
	duration_ms: number;
	bytes: number;
	messages: number;
	ads_ms: number;
	gaps: number;
	failed: number;
	done: number;
}

export interface ServerDay {
	day: number;
	at: number;
	free: number | null;
	recordings: number;
	viewers: number;
	received: number;
	served: number;
	receive_rate: number | null;
	serve_rate: number | null;
}

export interface HistoryStats {
	today: number;
	channels: ChannelDay[];
	users: { id: number; name: string }[];
	viewing: { day: number; id: number; game: string; ms: number }[];
	library: { opened: number; finished: number };
	server: ServerDay[];
	incidents: Record<number, number>;
}

export const DAY = 86_400_000;

/** Days with no samples stay missing. A measured zero has its own meaning. */
export function daily<T extends { day: number }>(
	rows: T[],
	days: number,
	today: number,
	value: (row: T) => number | null,
	knownFrom: number,
) {
	const first = today - days + 1;
	const result = Array.from({ length: days }, (_, i): number | null => (first + i >= knownFrom ? 0 : null));
	for (const row of rows) {
		const index = row.day - first;
		const amount = value(row);
		if (index >= 0 && index < days && amount !== null) result[index] = (result[index] ?? 0) + amount;
	}
	return result;
}

/** Days of recording the free space holds at the pace of the days shown, or null before there are three to go by. */
export function daysOfSpace(free: number, server: Pick<ServerDay, 'day' | 'received'>[], today: number) {
	const first = server.reduce((earliest, row) => Math.min(earliest, row.day), today);
	const received = sum(server, (row) => row.received);
	const measured = today - first + 1;
	return measured < 3 || received <= 0 ? null : Math.floor(free / (received / measured));
}

export function sum<T>(rows: T[], value: (row: T) => number) {
	return rows.reduce((total, row) => total + value(row), 0);
}

export function rank<T, K>(rows: T[], key: (row: T) => K, value: (row: T) => number) {
	const totals = new Map<K, number>();
	for (const row of rows) {
		const id = key(row);
		totals.set(id, (totals.get(id) ?? 0) + value(row));
	}
	return [...totals].sort((a, b) => b[1] - a[1]);
}
