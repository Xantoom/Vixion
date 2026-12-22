import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useT } from '@/i18n';
import { type SearchHit, api } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { streamersQuery } from '@/lib/queries';
import { Avatar } from '@/ui/Avatar';
import { LiveBadge } from '@/ui/MediaStatus';
import { Spinner } from '@/ui/Spinner';

interface Suggestion {
	login: string;
	name: string;
	avatar: string | null;
	live: boolean;
	detail: string | null;
	watched: boolean;
}

/** A login typed or pasted as a twitch.tv link. */
function loginOf(text: string): string | null {
	const login = text.trim().replace(/\/+$/, '').split('/').pop()?.replace(/^@/, '').toLowerCase() ?? '';
	return /^\w{1,25}$/.test(login) ? login : null;
}

/** Focuses the search from anywhere with “/” or Ctrl+K. */
export function focusChannelSearch() {
	const input = document.querySelector<HTMLInputElement>('#channel-search');
	if (input?.getClientRects().length) input.focus();
	else document.getElementById('open-channel-search')?.click();
}

/**
 * The search box of the top bar: channels recorded here first, as soon as a letter is typed, then
 * Twitch's channels. Picking one opens its page, where it can be added.
 */
export function ChannelSearch({ onDone }: { onDone?: () => void }) {
	const t = useT();
	const navigate = useNavigate();
	const listId = useId();
	const input = useRef<HTMLInputElement>(null);
	const [text, setText] = useState('');
	const [open, setOpen] = useState(false);
	const [selected, setSelected] = useState<string | null>(null);
	const needle = useDeferredValue(text.trim().toLowerCase());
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
		const watched = (local.data ?? [])
			.filter((s) => s.login.includes(needle) || s.display_name.toLowerCase().includes(needle))
			.slice(0, 5)
			.map((s) => ({
				login: s.login,
				name: s.display_name,
				avatar: s.avatar_url,
				live: s.live !== null || !!s.recording,
				detail: s.live?.game ?? null,
				watched: true,
			}));
		const known = new Set((local.data ?? []).map((s) => s.login));
		const found = (remoteNeedle === needle ? (remote.data ?? []) : [])
			.filter((hit) => !known.has(hit.login))
			.map((hit) => ({
				login: hit.login,
				name: hit.display_name,
				avatar: hit.avatar_url,
				live: hit.live,
				detail: hit.live && hit.game ? hit.game : t.search.followers(formatNumber(hit.followers)),
				watched: false,
			}));
		return [...watched, ...found];
	}, [needle, local.data, remote.data, remoteNeedle, t]);

	const active = Math.max(
		0,
		suggestions.findIndex((item) => item.login === selected),
	);
	const expanded = !!onDone;
	useEffect(() => {
		if (expanded) input.current?.focus();
		const onKey = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
			const target = event.target as HTMLElement | null;
			if (target?.closest('input, textarea, select, [contenteditable]')) return;
			if (event.key === '/' || (event.key === 'k' && (event.ctrlKey || event.metaKey))) {
				event.preventDefault();
				focusChannelSearch();
			}
		};
		window.addEventListener('keydown', onKey);
		return () => {
			window.removeEventListener('keydown', onKey);
		};
	}, [expanded]);

	const go = (login: string) => {
		setText('');
		setOpen(false);
		setSelected(null);
		// The shell closes mobile search on navigation. Only dismissal restores the trigger.
		if (window.location.pathname === '/' + login) onDone?.();
		void navigate({ to: '/$login', params: { login } });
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
			const picked = suggestions[active]?.login ?? loginOf(text);
			if (picked) go(picked);
		} else if (event.key === 'Escape') {
			event.preventDefault();
			setText('');
			setSelected(null);
			setOpen(false);
			onDone?.();
		}
	};

	const showList = open && needle !== '';
	useEffect(() => {
		if (showList) document.getElementById(listId + '-' + active)?.scrollIntoView({ block: 'nearest' });
	}, [active, listId, showList, suggestions.length]);
	const searching = local.isLoading || (needle.length >= 2 && (remoteNeedle !== needle || remote.isFetching));
	const failed = needle.length >= 2 && remote.isError;
	const status = suggestions.length ? t.search.count(suggestions.length) : failed ? t.search.failed : t.search.none;

	return (
		<div className="relative min-w-0 w-full">
			<Search
				size={18}
				className="text-fg-faint pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2"
			/>
			<input
				ref={input}
				id="channel-search"
				type="search"
				role="combobox"
				aria-label={t.search.label}
				aria-keyshortcuts="/ Control+k Meta+k"
				aria-expanded={showList}
				aria-controls={showList ? listId : undefined}
				aria-autocomplete="list"
				aria-activedescendant={showList && suggestions[active] ? `${listId}-${active}` : undefined}
				autoComplete="off"
				autoCapitalize="none"
				spellCheck={false}
				placeholder={t.search.placeholder}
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
				className="bg-raised text-sm placeholder:text-fg-faint ring-1 ring-inset ring-control-border focus:ring-2 focus:ring-accent h-11 w-full rounded-sm pe-11 ps-10 outline-none [&::-webkit-search-cancel-button]:hidden"
			/>
			{text ? (
				<button
					type="button"
					aria-label={t.common.clearSearch}
					data-tip={t.common.clearSearch}
					onClick={() => {
						setText('');
						setSelected(null);
						input.current?.focus();
					}}
					className="text-fg-faint hover:text-fg absolute top-1/2 right-0 grid size-11 -translate-y-1/2 place-items-center rounded-xs"
				>
					<X size={16} />
				</button>
			) : (
				<kbd className="text-sm text-fg-faint border-line-strong pointer-events-none absolute top-1/2 right-3.5 hidden -translate-y-1/2 rounded-xs border px-1.5 font-sans leading-5 lg:block">
					/
				</kbd>
			)}
			<span role="status" className="x-visually-hidden">
				{showList && !searching ? status : ''}
			</span>
			{showList ? (
				<div
					className="menu-in bg-bg border-line absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-md border shadow-md"
					onPointerDown={(event) => {
						// Keeps the focus in the field, so the list stays open.
						event.preventDefault();
					}}
				>
					<ul
						id={listId}
						role="listbox"
						aria-label={t.search.label}
						className="max-h-[min(70dvh,calc(100dvh-5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] overscroll-contain overflow-y-auto p-1.5"
					>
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
									go(suggestion.login);
								}}
								className="aria-selected:bg-accent-soft aria-selected:ring-1 aria-selected:ring-inset aria-selected:ring-accent flex cursor-pointer items-center gap-3 rounded-sm px-2.5 py-2"
							>
								<Avatar
									src={suggestion.avatar}
									name={suggestion.name}
									size={36}
									live={suggestion.live}
								/>
								<span className="flex min-w-0 flex-1 flex-col">
									<span className="text-md truncate font-medium">{suggestion.name}</span>
									{suggestion.detail ? (
										<span className="text-sm text-fg-faint truncate">{suggestion.detail}</span>
									) : null}
								</span>
								<span className="flex flex-col items-end gap-1">
									{suggestion.live ? <LiveBadge /> : null}
									{suggestion.watched ? (
										<span className="x-badge" data-tone="accent">
											{t.channel.watched}
										</span>
									) : null}
								</span>
							</li>
						))}
					</ul>
					{suggestions.length === 0 ? (
						<p className="text-sm text-fg-faint flex items-center justify-center gap-2 px-4 py-5">
							{searching ? <Spinner /> : status}
						</p>
					) : null}
				</div>
			) : null}
		</div>
	);
}
