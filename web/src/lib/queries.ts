import { type ChannelPage, type StreamDetail, type Stats, type Streamer, api } from './api';

/**
 * The queries pages open with, kept out of the pages so the router can start them (on hover, or
 * before a page's code has arrived) without loading that code.
 */
export const streamersQuery = {
	queryKey: ['streamers'],
	queryFn: async () => api.get<Streamer[]>('/streamers'),
	refetchInterval: 15_000,
};

/** What the recordings take on the disk. */
export const statsQuery = { queryKey: ['stats'], queryFn: async () => api.get<Stats>('/stats'), staleTime: 60_000 };

export function channelQuery(login: string) {
	return {
		queryKey: ['channel', login],
		queryFn: async () => api.get<ChannelPage>(`/channels/${login}`),
		// Often while the channel is live or recorded (progress moves), else now and then: a live
		// starting still shows within two minutes.
		refetchInterval: (query: { state: { data?: ChannelPage } }) => {
			const data = query.state.data;
			const active = data?.streamer?.recording || data?.streamer?.live || data?.profile?.live;
			return active ? 20_000 : 120_000;
		},
	};
}

/** Share prefetches briefly so a new visit picks up playback on other devices. */
const DETAIL_FRESH_MS = 10_000;

const preconnected = new Set<string>();

/** Warms up DNS + TCP + TLS to the separate media origin before the player asks for the first byte. */
export function preconnectMedia(videoUrl: string) {
	if (typeof document === 'undefined') return;
	try {
		const origin = new URL(videoUrl, window.location.origin).origin;
		if (origin === window.location.origin || preconnected.has(origin)) return;
		preconnected.add(origin);
		const link = document.createElement('link');
		link.rel = 'preconnect';
		link.href = origin;
		link.crossOrigin = 'anonymous';
		document.head.append(link);
	} catch {
		// Malformed URL: skip.
	}
}

/** The media link changes on every answer: the page keeps the one it opened with. */
export function streamQuery(id: string) {
	return {
		queryKey: ['stream', id],
		queryFn: async () => {
			const detail = await api.get<StreamDetail>(`/streams/${id}`);
			preconnectMedia(detail.video_url);
			return detail;
		},
		staleTime: DETAIL_FRESH_MS,
	};
}
