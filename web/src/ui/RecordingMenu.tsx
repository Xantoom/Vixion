import { useQueryClient } from '@tanstack/react-query';
import { Bookmark, CircleCheck, Clock, EllipsisVertical, Heart, Trash2, Undo2 } from 'lucide-react';
import { IconButton, Menu, MenuItem, MenuSeparator, useConfirm } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { api, type StreamSummary } from '@/lib/api';
import { forgetProgress, watched } from '@/lib/progress';
import { useCan, useMe } from '@/lib/session';
import { toast } from './Toasts';

/** Everything that can be done with a recording, behind one button. */
export function RecordingMenu({ stream, trashed = false }: { stream: StreamSummary; trashed?: boolean }) {
	const t = useT();
	const owner = useMe().id;
	const canKeep = useCan('streams.keep');
	const canDelete = useCan('streams.delete');
	const client = useQueryClient();
	const { run, busy } = useAction('toast');
	const [dialog, ask] = useConfirm();
	const title = stream.title || t.stream.untitled;
	const finished = watched(stream) === 1;

	const act = (action: () => Promise<unknown>, done?: string) =>
		void run(async () => {
			await action();
			if (done) toast.ok(done);
			await Promise.all(
				['library', 'channel', 'streamers', 'stream'].map(async (key) =>
					client.invalidateQueries({ queryKey: [key] }),
				),
			);
		});
	const mark = (change: { favorite?: boolean; later?: boolean; position_ms?: number }) => {
		act(async () => {
			await api.patch(`/library/${stream.id}`, { owner, ...change });
			if (change.position_ms !== undefined) forgetProgress([stream.id]);
		});
	};
	const remove = async () => {
		const ok = await ask({
			title: trashed ? t.trash.eraseTitle : t.stream.deleteTitle,
			description: trashed ? t.trash.eraseLead(title) : t.stream.deleteLead(title),
			icon: <Trash2 />,
			confirm: trashed ? t.trash.erase : t.common.delete,
			cancel: t.common.cancel,
			tone: 'danger',
		});
		if (!ok) return;
		act(
			async () => {
				await api.delete(`/streams/${stream.id}${trashed ? '?forever=true' : ''}`);
				forgetProgress([stream.id]);
			},
			trashed ? t.trash.erased : t.stream.deleted,
		);
	};

	return (
		<>
			<Menu
				label={t.stream.actions}
				className="w-64"
				trigger={(props) => (
					<IconButton {...props} label={t.stream.actions} busy={busy}>
						<EllipsisVertical />
					</IconButton>
				)}
			>
				{trashed ? (
					<MenuItem
						icon={<Undo2 />}
						onSelect={() => {
							act(async () => api.post(`/streams/${stream.id}/restore`, {}), t.trash.restored);
						}}
					>
						{t.trash.restore}
					</MenuItem>
				) : (
					<>
						<MenuItem
							icon={<Heart fill={stream.favorite ? 'currentColor' : 'none'} />}
							onSelect={() => {
								mark({ favorite: !stream.favorite });
							}}
						>
							{stream.favorite ? t.library.remove : t.library.add}
						</MenuItem>
						<MenuItem
							icon={<Clock />}
							onSelect={() => {
								mark({ later: !stream.later });
							}}
						>
							{stream.later ? t.library.unqueue : t.library.later}
						</MenuItem>
						{stream.duration_ms > 0 ? (
							<MenuItem
								icon={<CircleCheck />}
								onSelect={() => {
									mark({ position_ms: finished ? 0 : stream.duration_ms });
								}}
							>
								{finished ? t.library.unwatched : t.library.watched}
							</MenuItem>
						) : null}
						{canKeep ? (
							<MenuItem
								icon={<Bookmark fill={stream.keep_forever ? 'currentColor' : 'none'} />}
								onSelect={() => {
									act(async () =>
										api.patch(`/streams/${stream.id}`, { keep_forever: !stream.keep_forever }),
									);
								}}
							>
								{stream.keep_forever ? t.stream.unkeep : t.stream.keep}
							</MenuItem>
						) : null}
					</>
				)}
				{canDelete ? (
					<>
						<MenuSeparator />
						<MenuItem icon={<Trash2 />} tone="danger" onSelect={() => void remove()}>
							{trashed ? t.trash.erase : t.stream.delete}
						</MenuItem>
					</>
				) : null}
			</Menu>
			{dialog}
		</>
	);
}
