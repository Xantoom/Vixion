import { afterAll, beforeAll, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { en } from '@/i18n/en';
import { ApiError, type StreamSummary } from '@/lib/api';
import { ArchiveBadges, CaptureBadge, RecordingBadge, WatchProgress } from './MediaStatus';
import { LoadFailure, NoMatches } from './States';

const languages = Object.getOwnPropertyDescriptor(navigator, 'languages');
beforeAll(() => {
	Object.defineProperty(navigator, 'languages', { configurable: true, value: ['en'] });
});
afterAll(() => {
	if (languages) Object.defineProperty(navigator, 'languages', languages);
	else Reflect.deleteProperty(navigator, 'languages');
});

test('retry screens distinguish the server, access and Twitch without exposing raw errors', () => {
	for (const [status, code, title] of [
		[0, 'network', en.errors.unreachable],
		[403, 'forbidden', en.errors.forbidden],
		[502, 'upstream', en.serverErrors.upstream],
		[500, 'internal', en.errors.load],
	] as const) {
		const html = renderToStaticMarkup(
			<LoadFailure full error={new ApiError(status, code, 'private detail')} retry={() => {}} />,
		);
		expect(html).toContain(title!);
		expect(html).toContain(en.common.retry);
		expect(html).not.toContain('private detail');
	}
});

test('empty filter results offer a reset instead of a retry', () => {
	const html = renderToStaticMarkup(<NoMatches reset={() => {}} />);
	expect(html).toContain(en.channel.resetFilters);
	expect(html).not.toContain(en.common.retry);
});

test('live status stays separate from stopped, disabled or pending capture', () => {
	const badge = (monitored: boolean, stopped: boolean) =>
		renderToStaticMarkup(<CaptureBadge streamer={{ monitored, stopped, recording: null }} />);
	expect(badge(true, true)).toContain(en.streamers.stopped);
	expect(badge(false, false)).toContain(en.streamers.disabled);
	expect(badge(true, false)).toContain(en.streamers.paused);
	for (const state of ['waiting', 'ad', 'recording'] as const) {
		expect(renderToStaticMarkup(<RecordingBadge state={state} />)).toContain(en.streamers[state]);
	}
});

test('only unprotected archives warn in the final 48 hours', () => {
	const hour = 3600000;
	const stream = { status: 'done', expires_at: 48 * hour, keep_forever: false } as const;
	const flags = (overrides: Partial<StreamSummary>) =>
		renderToStaticMarkup(<ArchiveBadges now={0} finished={false} stream={{ ...stream, ...overrides }} />);
	expect(flags({})).toContain('Expires');
	expect(flags({ expires_at: stream.expires_at + 1 })).toBe('');
	expect(flags({ expires_at: null })).toBe('');
	expect(flags({ status: 'recording' })).toBe('');
	expect(flags({ keep_forever: true })).toContain(en.stream.kept);
	expect(flags({ keep_forever: true })).not.toContain('Expires');
	expect(flags({ expires_at: 0 })).toContain(en.stream.expired);
	expect(flags({ status: 'failed' })).toContain(en.stream.failed);
});

test('watch progress has an accessible percentage and is absent on unplayed recordings', () => {
	expect(renderToStaticMarkup(<WatchProgress value={0.316} />)).toContain('aria-valuenow="32"');
	expect(renderToStaticMarkup(<WatchProgress value={null} />)).toBe('');
});
