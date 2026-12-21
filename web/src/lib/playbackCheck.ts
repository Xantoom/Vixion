/** The picture formats Twitch sends, each as the kind of file Vixion records. */
export const FORMATS = [
	{ name: 'H.264', type: 'video/mp4; codecs="avc1.64002A,mp4a.40.2"' },
	{ name: 'HEVC', type: 'video/mp4; codecs="hvc1.1.6.L150.B0,mp4a.40.2"' },
	{ name: 'AV1', type: 'video/mp4; codecs="av01.0.12M.08,mp4a.40.2"' },
] as const;

export type Reach = 'ok' | 'mixed' | 'blocked';

/** Whether this browser gets an answer from the video port, the way the player asks for videos. */
export async function reach(origin: string, page = window.location.protocol): Promise<Reach> {
	// A secure page may not load anything from a plain one: browsers block it without asking.
	if (page === 'https:' && origin.startsWith('http://')) return 'mixed';
	try {
		const response = await fetch(`${origin}/media/check`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
		return response.ok && (await response.text()) === 'vixion' ? 'ok' : 'blocked';
	} catch {
		return 'blocked';
	}
}

/** What this browser can play, asked the way the player does. */
export function playable(): string[] {
	const source = (window as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource ?? window.MediaSource;
	const video = document.createElement('video');
	return FORMATS.filter(({ type }) =>
		source ? source.isTypeSupported(type) : video.canPlayType(type) === 'probably',
	).map(({ name }) => name);
}
