import { useQueryClient } from '@tanstack/react-query';
import { useAction } from '@/lib/action';
import { api, type StreamSummary } from '@/lib/api';
import { forgetProgress } from '@/lib/progress';
import { useMe } from '@/lib/session';
import { toast } from './Toasts';

/** What can be changed about a recording, from its picture or its menu; every list then shows it. */
export function useRecordingActions(stream: StreamSummary) {
	const owner = useMe().id;
	const client = useQueryClient();
	const { run, busy } = useAction('toast');
	const act = async (action: () => Promise<unknown>, done?: string) =>
		run(async () => {
			await action();
			if (done) toast.ok(done);
			await Promise.all(
				['library', 'channel', 'streamers', 'stream'].map(async (key) =>
					client.invalidateQueries({ queryKey: [key] }),
				),
			);
		});
	const mark = async (change: { favorite?: boolean; later?: boolean; position_ms?: number }) =>
		act(async () => {
			await api.patch(`/library/${stream.id}`, { owner, ...change });
			if (change.position_ms !== undefined) forgetProgress([stream.id]);
		});
	return { act, mark, busy };
}
