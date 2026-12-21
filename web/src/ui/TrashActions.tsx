import { useQueryClient } from '@tanstack/react-query';
import { Trash2, Undo2 } from 'lucide-react';
import { IconButton, useConfirm } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { api, type StreamSummary } from '@/lib/api';
import { forgetProgress } from '@/lib/progress';
import { toast } from './Toasts';

/** Puts a deleted recording back, or deletes it for good before its day in the trash is over. */
export function TrashActions({ stream }: { stream: StreamSummary }) {
	const t = useT();
	const client = useQueryClient();
	const { run, busy } = useAction('toast');
	const [dialog, ask] = useConfirm();
	const act = async (action: () => Promise<unknown>, done: string) =>
		run(async () => {
			await action();
			toast.ok(done);
			await client.invalidateQueries();
		});
	const erase = async () => {
		const ok = await ask({
			title: t.trash.eraseTitle,
			description: t.trash.eraseLead(stream.title || t.stream.untitled),
			icon: <Trash2 />,
			confirm: t.trash.erase,
			cancel: t.common.cancel,
			tone: 'danger',
		});
		if (!ok) return;
		await act(async () => {
			await api.delete(`/streams/${stream.id}?forever=true`);
			forgetProgress([stream.id]);
		}, t.trash.erased);
	};
	return (
		<div className="media-actions flex flex-none gap-1">
			<IconButton
				label={t.trash.restore}
				disabled={busy}
				onClick={() => void act(async () => api.post(`/streams/${stream.id}/restore`, {}), t.trash.restored)}
			>
				<Undo2 />
			</IconButton>
			<IconButton label={t.trash.erase} disabled={busy} onClick={() => void erase()}>
				<Trash2 />
			</IconButton>
			{dialog}
		</div>
	);
}
