import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Bookmark, Clock, ClockAlert, Download, Pencil, Play, Scissors, Search, Trash2 } from 'lucide-react';
import { type ReactNode, useCallback, useRef, useState } from 'react';
import { Button, buttonProps, IconButton, useConfirm } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { api, type ChatLine, type StreamDetail } from '@/lib/api';
import { formatClock, formatDateTime, formatNumber } from '@/lib/format';
import { useMe } from '@/lib/session';
import { PageLoading } from '@/ui/Spinner';
import { LoadFailure } from '@/ui/States';
import { ChatOptions } from './ChatOptions';
import { ChatSearch } from './ChatSearch';
import type { Clock as Playhead } from './clock';
import { clipUrl, type Moment, parseTime, peaks, timeText } from './moments';
import { Summary } from './Summary';
import { ViewerCurve } from './ViewerCurve';

/** What a recording's timeline shows, read again now and then while it is still being recorded. */
export function useMoments(id: number, hasChat: boolean, growing: boolean) {
	const refetchInterval = growing ? 60_000 : false;
	const owner = useMe().id;
	const base = `/streams/${id}`;
	const saved = useQuery({
		queryKey: ['moments', owner, id],
		queryFn: async () => api.get<Moment[]>(base + '/moments'),
	});
	const activity = useQuery({
		queryKey: ['activity', id],
		queryFn: async () => api.get<number[]>(base + '/chat/activity'),
		enabled: hasChat,
		staleTime: Infinity,
		refetchInterval,
	});
	const chatters = useQuery({
		queryKey: ['chatters', id],
		queryFn: async () => api.get<number>(base + '/chatters'),
		enabled: hasChat,
		staleTime: Infinity,
		refetchInterval,
	});
	const viewers = useQuery({
		queryKey: ['viewers', id],
		queryFn: async () => api.get<[number, number][]>(base + '/viewers'),
		staleTime: Infinity,
		refetchInterval,
	});
	return { saved, activity, viewers, chatters };
}

interface Props {
	stream: StreamDetail;
	clock: Playhead;
	data: ReturnType<typeof useMoments>;
	onSeek: (ms: number) => void;
	onClip: (moment: Moment) => void;
	/** Set for those who may download. */
	download: string | null;
	/** When the recording, and its clips with it, goes: only if it is soon. */
	expiresSoon: number | null;
	/** The chat, given what its lines can ask of the panel. */
	children: (ask: { onAuthor: (login: string) => void; onBookmark: (line: ChatLine) => void }) => ReactNode;
}

export function ReplayPanel({ stream, clock, data, onSeek, onClip, download, expiresSoon, children }: Props) {
	const { id, duration_ms: duration } = stream;
	const hasChat = stream.chat_messages > 0;
	const t = useT();
	const chatButton = useRef<HTMLButtonElement>(null);
	const [tab, setTab] = useState<'chat' | 'search' | 'moments'>(
		window.location.hash === '#moments' ? 'moments' : 'chat',
	);
	const [draft, setDraft] = useState<Moment | null>(null);
	const [asked, setAsked] = useState({ text: '', turn: 0 });
	// The same functions on every draw, so the chat's lines don't draw again.
	const onAuthor = useCallback((login: string) => {
		setAsked(({ turn }) => ({ text: `@${login}`, turn: turn + 1 }));
		setTab('search');
	}, []);
	const onBookmark = useCallback((line: ChatLine) => {
		const note = `${line.n || line.u}: ${line.m ?? ''}`.slice(0, 1000);
		setDraft({ id: 0, title: '', note, start_ms: Math.max(0, line.o), end_ms: null });
		setTab('moments');
	}, []);
	const [dialog, ask] = useConfirm();
	const { busy, run } = useAction('toast');
	const client = useQueryClient();
	const url = `/streams/${id}/moments`;
	const refresh = async () => {
		await Promise.all([
			client.invalidateQueries({ queryKey: ['moments'] }),
			client.invalidateQueries({ queryKey: ['library'] }),
		]);
	};
	const remove = async (item: Moment) => {
		if (
			!(await ask({
				title: t.moments.delete,
				description: (
					<>
						<strong>{item.title}</strong>
						<br />
						{t.moments.keep}
					</>
				),
				icon: <Trash2 />,
				confirm: t.common.delete,
				cancel: t.common.cancel,
				tone: 'danger',
			}))
		)
			return;
		await run(async () => {
			await api.delete(`${url}/${item.id}`);
			await refresh();
		});
	};
	const start = (clip: boolean) => {
		const at = Math.max(0, Math.min(duration - 1, Math.floor(clock.get() * 1000)));
		setDraft({ id: 0, title: '', note: '', start_ms: at, end_ms: clip ? Math.min(duration, at + 30000) : null });
	};
	const counts = data.activity.data ?? [];
	const highlights = peaks(counts, duration);
	return (
		<>
			<div className="@container border-b border-line">
				<div className="flex items-center gap-1 px-2 h-14">
					<button
						type="button"
						className="side-tab"
						ref={chatButton}
						aria-pressed={tab === 'chat'}
						onClick={() => {
							setTab('chat');
						}}
					>
						{t.moments.chat}
					</button>
					<button
						type="button"
						aria-pressed={tab === 'moments'}
						className="side-tab min-w-0"
						onClick={() => {
							setTab('moments');
						}}
					>
						<span className="truncate">{t.moments.title}</span>
					</button>
					<div className="ms-auto flex items-center gap-1">
						{hasChat ? (
							<IconButton
								label={t.moments.search}
								aria-pressed={tab === 'search'}
								onClick={() => {
									setTab(tab === 'search' ? 'chat' : 'search');
								}}
							>
								<Search />
							</IconButton>
						) : null}
						{hasChat ? <ChatOptions /> : null}
					</div>
				</div>
			</div>
			{tab === 'chat' ? children({ onAuthor, onBookmark }) : null}
			{hasChat ? (
				<div className="min-h-0 flex-1 flex-col" style={{ display: tab === 'search' ? 'flex' : 'none' }}>
					<ChatSearch
						key={asked.turn}
						asked={asked.text}
						id={id}
						onSeek={(ms) => {
							onSeek(ms);
							setTab('chat');
							chatButton.current?.focus();
						}}
					/>
				</div>
			) : null}
			<div hidden={tab !== 'moments'} className="min-h-0 overflow-y-auto overscroll-contain p-3">
				{draft ? (
					<Editor
						draft={draft}
						duration={duration}
						clock={clock}
						cancel={() => {
							setDraft(null);
						}}
						save={async (value) => {
							if (value.id) await api.put(`${url}/${value.id}`, value);
							else await api.post(url, value);
							setDraft(null);
							await refresh();
						}}
					/>
				) : (
					<div className="x-stack" data-gap="6">
						<div className="flex flex-wrap gap-2">
							<Button
								className="flex-1"
								onClick={() => {
									start(false);
								}}
							>
								<Bookmark />
								{t.moments.bookmark}
							</Button>
							<Button
								className="flex-1"
								onClick={() => {
									start(true);
								}}
							>
								<Scissors />
								{t.moments.clip}
							</Button>
						</div>
						{data.activity.error ? (
							<div className="x-stack">
								<p role="alert" className="text-md">
									{t.moments.activityError}
								</p>
								<Button onClick={() => void data.activity.refetch()}>{t.common.retry}</Button>
							</div>
						) : highlights.length ? (
							<section className="x-stack" data-gap="2">
								<h3 className="text-md flex items-center gap-2">
									<Activity size={16} />
									{t.moments.peaks}
								</h3>
								<div className="flex flex-wrap gap-2">
									{highlights.map((i) => {
										const at = Math.floor((i * duration) / counts.length);
										return (
											<Button
												key={i}
												size="sm"
												className="x-tabular"
												data-tip={t.moments.activity + ' · ' + formatNumber(counts[i] ?? 0)}
												onClick={() => {
													onSeek(at);
												}}
											>
												{formatClock(at / 1000)}
											</Button>
										);
									})}
								</div>
							</section>
						) : null}
						<ViewerCurve points={data.viewers.data ?? []} duration={duration} onSeek={onSeek} />
						<Summary stream={stream} chatters={data.chatters.data} />
						<section>
							<h3 className="text-md mb-2">{t.moments.saved}</h3>
							{expiresSoon && data.saved.data?.some((item) => item.end_ms !== null) ? (
								<p className="flex gap-2 mb-2 text-sm text-warning">
									<ClockAlert className="flex-none mt-0.5" size={16} aria-hidden />
									{t.moments.expires(formatDateTime(expiresSoon), !!download)}
								</p>
							) : null}
							{data.saved.isPending ? (
								<PageLoading />
							) : data.saved.error ? (
								<LoadFailure
									error={data.saved.error}
									busy={data.saved.isFetching}
									retry={() => void data.saved.refetch()}
								/>
							) : data.saved.data.length === 0 ? (
								<p className="text-fg-muted text-sm">{t.moments.empty}</p>
							) : (
								<ul className="divide-line divide-y">
									{data.saved.data.map((item) => (
										<li key={item.id} className="flex items-start gap-1 py-2">
											<button
												type="button"
												className="min-w-0 flex-1 text-start hover:text-accent py-1 [overflow-wrap:anywhere]"
												onClick={() => {
													if (item.end_ms !== null) {
														onClip(item);
														setTab('chat');
													} else onSeek(item.start_ms);
												}}
											>
												<span className="flex flex-wrap items-center gap-1 text-accent text-md x-tabular">
													{item.end_ms !== null ? <Play size={14} /> : <Bookmark size={14} />}
													{formatClock(item.start_ms / 1000)}
													{item.end_ms !== null
														? ' – ' + formatClock(item.end_ms / 1000)
														: ''}
												</span>
												<span className="block font-medium">{item.title}</span>
												{item.note ? (
													<span className="block text-sm text-fg-muted whitespace-pre-wrap">
														{item.note}
													</span>
												) : null}
											</button>
											{download && item.end_ms !== null ? (
												<a
													{...buttonProps({ variant: 'ghost' })}
													data-icon=""
													href={clipUrl(download, item)}
													download
													aria-label={t.moments.export}
													data-tip={t.moments.export}
												>
													<Download />
												</a>
											) : null}
											<IconButton
												label={t.moments.edit}
												onClick={() => {
													setDraft(item);
												}}
											>
												<Pencil />
											</IconButton>
											<IconButton
												label={t.common.delete}
												disabled={busy}
												onClick={() => void remove(item)}
											>
												<Trash2 />
											</IconButton>
										</li>
									))}
								</ul>
							)}
						</section>
					</div>
				)}
			</div>
			{dialog}
		</>
	);
}

function Editor({
	draft,
	clock,
	duration,
	cancel,
	save,
}: {
	draft: Moment;
	clock: Playhead;
	duration: number;
	cancel: () => void;
	save: (value: Moment) => Promise<void>;
}) {
	const t = useT();
	const clip = draft.end_ms !== null;
	const [start, setStart] = useState(timeText(draft.start_ms));
	const [end, setEnd] = useState(timeText(draft.end_ms ?? 0));
	const { busy, run, error } = useAction();
	const startMs = parseTime(start);
	const endMs = parseTime(end);
	const invalid = !(startMs >= 0 && startMs < duration)
		? t.moments.invalid
		: clip && !(endMs > startMs && endMs <= duration)
			? t.moments.invalidEnd
			: null;
	const timeInput = (label: string, value: string, set: (next: string) => void) => (
		<div className="x-field">
			<span className="x-label">{label}</span>
			<div className="flex gap-1">
				<input
					aria-label={label}
					className="x-input min-w-0 flex-1 x-tabular"
					value={value}
					onChange={(event) => {
						set(event.target.value);
					}}
				/>
				<IconButton
					label={t.moments.now}
					onClick={() => {
						set(timeText(Math.min(duration, Math.round(clock.get() * 1000))));
					}}
				>
					<Clock />
				</IconButton>
			</div>
		</div>
	);
	return (
		<form
			className="x-stack reveal"
			onSubmit={(event) => {
				event.preventDefault();
				const form = new FormData(event.currentTarget);
				const title =
					(form.get('title') as string).trim() ||
					(clip ? t.moments.clip : t.moments.bookmark) + ' ' + formatClock(startMs / 1000);
				if (!invalid)
					void run(async () =>
						save({
							id: draft.id,
							start_ms: startMs,
							end_ms: clip ? endMs : null,
							title,
							note: form.get('note') as string,
						}),
					);
			}}
		>
			<h3>{draft.id ? t.moments.edit : clip ? t.moments.newClip : t.moments.newBookmark}</h3>
			<label className="x-field">
				<span className="x-label">{t.moments.name}</span>
				<input
					className="x-input"
					name="title"
					defaultValue={draft.title}
					maxLength={100}
					placeholder={clip ? t.moments.clip : t.moments.bookmark}
				/>
			</label>
			{timeInput(t.moments.start, start, setStart)}
			{clip ? timeInput(t.moments.end, end, setEnd) : null}
			{invalid ? (
				<p role="alert" className="x-error">
					{invalid}
				</p>
			) : null}
			<label className="x-field">
				<span className="x-label">{t.moments.note}</span>
				<textarea rows={2} className="x-input" name="note" defaultValue={draft.note} maxLength={1000} />
			</label>
			{clip ? <p className="text-sm text-fg-muted">{t.moments.source}</p> : null}
			{error ? (
				<p role="alert" className="x-error">
					{error}
				</p>
			) : null}
			<div className="x-cluster" data-justify="end">
				<Button onClick={cancel} disabled={busy}>
					{t.common.cancel}
				</Button>
				<Button type="submit" variant="primary" disabled={!!invalid || busy}>
					{t.common.save}
				</Button>
			</div>
		</form>
	);
}
