import { useQueryClient } from '@tanstack/react-query';
import { Bookmark, Trash2, Undo2, X } from 'lucide-react';
import { Button, IconButton, useConfirm } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { api, type StreamSummary } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import { forgetProgress } from '@/lib/progress';
import { useCan } from '@/lib/session';
import { toast } from './Toasts';

/** A button's word, which phones only have room to say, not to show. */
function Word({ children }: { children: string }) {
	return <span className="max-sm:sr-only">{children}</span>;
}

/** What can be done to several recordings at once. Takes the toolbar's place while choosing them. */
export function SelectionBar({
	chosen,
	shown,
	trashed,
	choose,
	close,
}: {
	chosen: StreamSummary[];
	shown: StreamSummary[];
	trashed: boolean;
	choose: (items: StreamSummary[]) => void;
	close: () => void;
}) {
	const t = useT();
	const s = t.selection;
	const canKeep = useCan('streams.keep');
	const canDelete = useCan('streams.delete');
	const client = useQueryClient();
	const { run, busy } = useAction('toast');
	const [dialog, ask] = useConfirm();
	const total = chosen.length;
	const size = formatBytes(chosen.reduce((sum, item) => sum + item.size_bytes, 0));
	const kept = total > 0 && chosen.every((item) => item.keep_forever);
	const every = shown.length > 0 && shown.every((item) => chosen.some(({ id }) => id === item.id));

	const act = async (each: (id: number) => Promise<unknown>, done: string) =>
		run(async () => {
			const results = await Promise.allSettled(chosen.map(async ({ id }) => each(id)));
			// Even after a failure: the others changed.
			await client.invalidateQueries();
			const failed = results.find((result) => result.status === 'rejected');
			if (failed) throw failed.reason;
			toast.ok(done);
			close();
		});
	const remove = async (forever: boolean) => {
		const ok = await ask({
			title: forever ? s.eraseTitle(total) : s.deleteTitle(total),
			description: forever ? s.eraseLead(size) : s.deleteLead(size),
			icon: <Trash2 />,
			confirm: forever ? t.trash.erase : t.common.delete,
			cancel: t.common.cancel,
			tone: 'danger',
		});
		if (!ok) return;
		await act(
			async (id) => {
				await api.delete(`/streams/${id}${forever ? '?forever=true' : ''}`);
				forgetProgress([id]);
			},
			forever ? s.erased(total) : s.deleted(total),
		);
	};
	const blocked = busy || total === 0;
	return (
		<div className="library-toolbar selection-bar flex flex-wrap items-center gap-2">
			<label className="x-check me-auto min-h-10">
				<input
					type="checkbox"
					aria-label={s.all}
					data-tip={s.all}
					checked={every}
					ref={(input) => {
						if (input) input.indeterminate = total > 0 && !every;
					}}
					onChange={() => {
						choose(every ? [] : shown);
					}}
				/>
				<span role="status" className="x-tabular">
					{s.count(total)}
					{total > 0 ? <span className="text-fg-muted"> {size}</span> : null}
				</span>
			</label>
			{trashed ? (
				<Button
					disabled={blocked}
					onClick={() => void act(async (id) => api.post(`/streams/${id}/restore`, {}), s.restored(total))}
				>
					<Undo2 />
					<Word>{t.trash.restore}</Word>
				</Button>
			) : canKeep ? (
				<Button
					disabled={blocked}
					onClick={() =>
						void act(
							async (id) => api.patch(`/streams/${id}`, { keep_forever: !kept }),
							kept ? s.unkept(total) : s.kept(total),
						)
					}
				>
					<Bookmark />
					<Word>{kept ? s.unkeep : s.keep}</Word>
				</Button>
			) : null}
			{canDelete ? (
				<Button variant="danger" disabled={blocked} busy={busy} onClick={() => void remove(trashed)}>
					<Trash2 />
					<Word>{t.common.delete}</Word>
				</Button>
			) : null}
			<IconButton label={s.done} disabled={busy} onClick={close}>
				<X />
			</IconButton>
			{dialog}
		</div>
	);
}
