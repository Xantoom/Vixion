import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useT } from '@/i18n';
import { api, type ChatAssets, type ChatLine } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { usePrefs } from '@/stores/prefs';
import { nameColor } from './chat';
import { chatFilter } from './chatFilter';
import { Badges, Message } from './ChatPanel';

/** Lines asked for: enough to fill the column once the bots and commands are out. */
const LINES = 60;
/** Past the end of any recording: the latest lines. */
const LATEST = 2_000_000_000;

/**
 * What the chat of a recording was saying at one time or, while it is being recorded, is saying now. Only to look
 * at: the player has the whole chat. It holds still under the pointer, to be read.
 */
export function ChatGlance({
	streamId,
	count,
	at,
}: {
	streamId: number;
	count: number;
	/** Null while recording. */ at: number | null;
}) {
	const t = useT();
	const [held, setHeld] = useState(false);
	const { hideBots: bots, hideCommands: commands, hidePeople: people } = usePrefs();
	const before = at === null ? LATEST : Math.round(at);
	const { data: assets } = useQuery({
		queryKey: ['chat-assets', streamId],
		queryFn: async () => api.get<ChatAssets>(`/streams/${streamId}/chat-assets`),
		staleTime: 60 * 60_000,
	});
	const { data } = useQuery({
		queryKey: ['chat-glance', streamId, before],
		queryFn: async () => api.get<ChatLine[]>(`/streams/${streamId}/chat?before=${before}&limit=${LINES}`),
		refetchInterval: at === null && !held ? 4000 : false,
		staleTime: at === null ? 0 : Infinity,
	});
	const lines = useMemo(() => {
		const hidden = chatFilter({ bots, commands, people });
		const gone = new Set(data?.filter(({ k }) => k === 'd').map(({ i }) => i));
		return (data ?? []).filter(
			(line) => (line.k === 'm' || line.k === 'a') && line.m && !gone.has(line.i) && !hidden(line),
		);
	}, [data, bots, commands, people]);
	return (
		<aside
			className="glance"
			aria-label={t.moments.chat}
			onPointerEnter={() => {
				setHeld(true);
			}}
			onPointerLeave={() => {
				setHeld(false);
			}}
		>
			<header>
				<h3>{t.moments.chat}</h3>
				<span>{t.moments.messages(formatNumber(count), count)}</span>
			</header>
			<ol>
				{lines.map((line) => (
					<li key={`${line.o}-${line.i ?? line.t}`}>
						<Badges line={line} assets={assets} />
						<span
							className="x-readable font-bold"
							style={{ '--x-color': nameColor(line) } as React.CSSProperties}
						>
							{line.n || line.u}
						</span>{' '}
						<Message line={line} assets={assets} />
					</li>
				))}
			</ol>
		</aside>
	);
}
