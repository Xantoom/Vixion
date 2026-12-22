import { Bookmark, CircleCheck, Clock, EllipsisVertical, Heart, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { IconButton, Menu, MenuItem, MenuSeparator, useConfirm } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { api, type StreamSummary } from '@/lib/api';
import { forgetProgress, watched } from '@/lib/progress';
import { useCan } from '@/lib/session';
import { useRecordingActions } from './useRecordingActions';

/** Everything that can be done with a recording, behind one button. */
export function RecordingMenu({
	stream,
	trashed = false,
	onPicture = false,
}: {
	stream: StreamSummary;
	trashed?: boolean;
	onPicture?: boolean;
}) {
	const t = useT();
	const canKeep = useCan('streams.keep');
	const canDelete = useCan('streams.delete');
	const actions = useRecordingActions(stream);
	const { busy } = actions;
	const [dialog, ask] = useConfirm();
	const title = stream.title || t.stream.untitled;
	const finished = watched(stream) === 1;

	const mark = (change: Parameters<typeof actions.mark>[0]) => void actions.mark(change);
	const act = (...given: Parameters<typeof actions.act>) => void actions.act(...given);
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
					<IconButton
						{...props}
						label={t.stream.actions}
						busy={busy}
						className={onPicture ? 'pic-act' : undefined}
					>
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

/** What is done most often, on the picture itself: put it aside for later, or among the favourites. */
export function QuickActions({ stream }: { stream: StreamSummary }) {
	const t = useT();
	const { mark, busy } = useRecordingActions(stream);
	/** What was just pressed, until the lists say so too. */
	const [chosen, setChosen] = useState<{ later?: boolean; favorite?: boolean }>({});
	const actions = [
		{ key: 'later', Icon: Clock, on: t.library.unqueue, off: t.library.later },
		{ key: 'favorite', Icon: Heart, on: t.library.remove, off: t.library.add },
	] as const;
	return actions.map(({ key, Icon, on, off }) => {
		const pressed = chosen[key] ?? stream[key];
		const label = pressed ? on : off;
		return (
			<button
				key={key}
				type="button"
				className="pic-act"
				aria-label={label}
				aria-pressed={pressed}
				data-tip={label}
				data-pop={chosen[key] ? '' : undefined}
				disabled={busy}
				onClick={() => {
					setChosen({ [key]: !pressed });
					void mark({ [key]: !pressed }).then(() => {
						setChosen({});
					});
				}}
			>
				<Icon aria-hidden fill={pressed && key === 'favorite' ? 'currentColor' : 'none'} />
			</button>
		);
	});
}
