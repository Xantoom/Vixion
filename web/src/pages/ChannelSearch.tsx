import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Check, Plus, Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useT } from '@/i18n';
import { useAction } from '@/lib/action';
import { type SearchHit, type Streamer, api } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { streamersQuery } from '@/lib/queries';
import { useCan } from '@/lib/session';
import { Avatar } from '@/ui/Avatar';
import { Spinner } from '@/ui/Spinner';
import { toast } from '@/ui/Toasts';

interface Suggestion {
	login: string;
	name: string;
	avatar: string | null;
	detail: string | null;
	/** Added here already. */
	known: boolean;
}

/** A name typed, or pasted as a twitch.tv link. */
const nameOf = (text: string) =>
	text.trim().replace(/\/+$/, '').split('/').pop()?.replace(/^@/, '').toLowerCase() ?? '';

/** Goes to the field from a page: the first streamer to add. */
export function focusChannelSearch() {
	document.getElementById('channel-search')?.focus();
}

/**
 * The field of the bar: it finds a Twitch channel and adds it. One that is here already opens its page, and so does
 * every one for those who can't add streamers.
 */
export function ChannelSearch() {
	const t = useT();
	const navigate = useNavigate();
	const client = useQueryClient();
	const canAdd = useCan('streamers.manage');
	const { busy, run } = useAction('toast');
	const listId = useId();
	const input = useRef<HTMLInputElement>(null);
	const [text, setText] = useState('');
	const [open, setOpen] = useState(false);
	const [selected, setSelected] = useState<string | null>(null);
	const needle = useDeferredValue(nameOf(text));
	// Twitch is asked once typing pauses.
	const [remoteNeedle, setRemoteNeedle] = useState('');
	useEffect(() => {
		const timer = setTimeout(() => {
			setRemoteNeedle(needle.length >= 2 ? needle : '');
		}, 220);
		return () => {
			clearTimeout(timer);
		};
	}, [needle]);

	const local = useQuery({ ...streamersQuery, enabled: open });
	const remote = useQuery({
		queryKey: ['twitch-search', remoteNeedle],
		queryFn: async () => api.get<SearchHit[]>(`/twitch/search?q=${encodeURIComponent(remoteNeedle)}`),
		enabled: open && remoteNeedle !== '',
		staleTime: 5 * 60_000,
	});

	const suggestions = useMemo<Suggestion[]>(() => {
		if (!needle) return [];
		const streamers = local.data ?? [];
		// First, since they are there at once: what Twitch answers doesn't move them.
		const here = streamers
			.filter((s) => s.login.includes(needle) || s.display_name.toLowerCase().includes(needle))
			.slice(0, 5)
			.map((s) => ({ login: s.login, name: s.display_name, avatar: s.avatar_url, detail: null, known: true }));
		const known = new Set(streamers.map((s) => s.login));
		const found = (remoteNeedle === needle ? (remote.data ?? []) : [])
			.filter((hit) => !known.has(hit.login))
			.map((hit) => ({
				login: hit.login,
				name: hit.display_name,
				avatar: hit.avatar_url,
				detail: t.search.followers(formatNumber(hit.followers)),
				known: false,
			}));
		return [...here, ...found];
	}, [needle, local.data, remote.data, remoteNeedle, t]);

	const active = Math.max(
		0,
		suggestions.findIndex((item) => item.login === selected),
	);
	const showList = open && needle !== '';
	const searching = local.isLoading || (needle.length >= 2 && (remoteNeedle !== needle || remote.isFetching));
	const failed = needle.length >= 2 && remote.isError;
	const status = suggestions.length ? t.search.count(suggestions.length) : failed ? t.search.failed : t.search.none;
	useEffect(() => {
		if (showList) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
	}, [active, listId, showList, suggestions.length]);

	const clear = () => {
		setText('');
		setSelected(null);
	};
	const pick = ({ login, name, known }: Pick<Suggestion, 'login' | 'name' | 'known'>) => {
		if (busy) return;
		clear();
		setOpen(false);
		if (known || !canAdd) {
			void navigate({ to: '/$login', params: { login } });
			return;
		}
		void run(async () => {
			const added = await api.post<Streamer>('/streamers', { login });
			await Promise.all([
				client.invalidateQueries({ queryKey: ['channel', added.login] }),
				client.invalidateQueries({ queryKey: streamersQuery.queryKey }),
			]);
			toast.ok(t.streamers.added(added.display_name || name));
		});
	};

	const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
		if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			setOpen(true);
			if (!suggestions.length) return;
			const step = event.key === 'ArrowDown' ? 1 : -1;
			const next = open ? active + step : step > 0 ? 0 : -1;
			setSelected(suggestions.at(next % suggestions.length)?.login ?? null);
		} else if (event.key === 'Enter') {
			event.preventDefault();
			const login = nameOf(text);
			const picked = suggestions[active];
			if (picked) pick(picked);
			// Twitch's search misses some channels: an exact name is tried all the same, never one still being looked up.
			else if (!searching && needle === login && /^\w{1,25}$/.test(login))
				pick({ login, name: login, known: false });
		} else if (event.key === 'Escape') {
			event.preventDefault();
			if (text) clear();
			else event.currentTarget.blur();
		}
	};

	const label = canAdd ? t.search.add : t.search.label;
	return (
		<search className="bar-search">
			<div className="x-search">
				{busy ? <Spinner size="sm" /> : canAdd ? <Plus aria-hidden /> : <Search aria-hidden />}
				<input
					ref={input}
					id="channel-search"
					className="x-input"
					type="search"
					role="combobox"
					aria-label={label}
					aria-keyshortcuts="/ Control+k Meta+k"
					aria-expanded={showList}
					aria-controls={showList ? listId : undefined}
					aria-autocomplete="list"
					aria-activedescendant={showList && suggestions[active] ? `${listId}-${active}` : undefined}
					autoComplete="off"
					autoCapitalize="none"
					spellCheck={false}
					placeholder={label}
					value={text}
					onChange={(event) => {
						setText(event.target.value);
						setSelected(null);
						setOpen(true);
					}}
					onFocus={() => {
						setOpen(true);
					}}
					onBlur={() => {
						setOpen(false);
					}}
					onKeyDown={onKeyDown}
				/>
				<kbd className="x-kbd" aria-hidden>
					/
				</kbd>
				<button
					type="button"
					aria-label={t.common.clearSearch}
					onClick={() => {
						clear();
						input.current?.focus();
					}}
				>
					<X aria-hidden />
				</button>
			</div>
			<span role="status" className="sr-only">
				{showList && !searching ? status : ''}
			</span>
			{showList ? (
				<div
					className="bar-found menu-in"
					onPointerDown={(event) => {
						// Keeps the focus in the field, so the list stays open.
						event.preventDefault();
					}}
				>
					<ul id={listId} role="listbox" aria-label={label}>
						{suggestions.map((suggestion, index) => (
							<li
								key={suggestion.login}
								id={`${listId}-${index}`}
								role="option"
								aria-selected={index === active}
								onPointerMove={() => {
									setSelected(suggestion.login);
								}}
								onClick={() => {
									pick(suggestion);
								}}
							>
								<Avatar src={suggestion.avatar} name={suggestion.name} size={36} />
								<span className="bar-hit">
									<b>{suggestion.name}</b>
									{suggestion.detail ? <span>{suggestion.detail}</span> : null}
								</span>
								{suggestion.known ? (
									<span className="bar-hit-end" data-known>
										<Check aria-hidden />
										{t.search.known}
									</span>
								) : canAdd ? (
									<span className="bar-hit-end">
										<Plus aria-hidden />
										{t.common.add}
									</span>
								) : null}
							</li>
						))}
					</ul>
					{suggestions.length === 0 ? <p>{searching ? <Spinner /> : status}</p> : null}
				</div>
			) : null}
		</search>
	);
}
