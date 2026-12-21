import { useQueryClient } from '@tanstack/react-query';
import { Clock, Heart, CircleCheck } from 'lucide-react';
import { useState } from 'react';
import { IconButton } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { api, type StreamSummary } from '@/lib/api';
import { forgetProgress, watched } from '@/lib/progress';
import { useMe } from '@/lib/session';

type Change = Pick<StreamSummary, 'favorite' | 'later' | 'position_ms'>;

export function LibraryActions({ stream, showWatched = false }: { stream: StreamSummary; showWatched?: boolean }) {
	const t = useT().library;
	const owner = useMe().id;
	const client = useQueryClient();
	const { run, busy } = useAction('toast');
	const [pending, setPending] = useState<keyof Change | null>(null);
	const finished = watched(stream) === 1;
	const update = <K extends keyof Change>(key: K, value: NonNullable<Change[K]>) => {
		setPending(key);
		void run(async () => {
			await api.patch(`/library/${stream.id}`, { owner, [key]: value });
			if (key === 'position_ms') {
				forgetProgress([stream.id]);
				await client.invalidateQueries({ queryKey: ['stream', String(stream.id)] });
			}
			await Promise.all(['library', 'channel'].map(async (key) => client.invalidateQueries({ queryKey: [key] })));
		}).finally(() => {
			setPending(null);
		});
	};
	const feedback = (key: keyof Change) => ({ busy: busy && pending === key, disabled: busy && pending !== key });
	return (
		<div className="media-actions flex flex-none gap-1">
			<IconButton
				label={stream.favorite ? t.remove : t.add}
				aria-pressed={stream.favorite}
				{...feedback('favorite')}
				onClick={() => {
					update('favorite', !stream.favorite);
				}}
			>
				<Heart fill={stream.favorite ? 'currentColor' : 'none'} />
			</IconButton>
			<IconButton
				label={stream.later ? t.unqueue : t.later}
				aria-pressed={stream.later}
				{...feedback('later')}
				onClick={() => {
					update('later', !stream.later);
				}}
			>
				<Clock />
			</IconButton>
			{showWatched && stream.duration_ms > 0 ? (
				<IconButton
					label={finished ? t.unwatched : t.watched}
					aria-pressed={finished}
					{...feedback('position_ms')}
					onClick={() => {
						update('position_ms', finished ? 0 : stream.duration_ms);
					}}
				>
					<CircleCheck />
				</IconButton>
			) : null}
		</div>
	);
}
