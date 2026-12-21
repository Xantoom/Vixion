import { useEffect } from 'react';
import { useMe } from '@/lib/session';

/** Keep the tab name specific even when two recordings share a channel. */
export function usePageTitle(page: string, ready = true) {
	// A slow destination first receives focus on main. Leave it alone if the user moved on.
	useEffect(() => {
		if (ready && document.activeElement?.id === 'main') focusContent(true);
	}, [ready]);
	const { server_name } = useMe();
	useEffect(() => {
		document.title = [page, server_name, 'Vixion'].filter(Boolean).join(' · ');
		return () => {
			document.title = 'Vixion';
		};
	}, [page, server_name]);
}

/** The player heading can fade away. Its named section stays visible. */
export function focusContent(preventScroll: boolean) {
	const main = document.getElementById('main');
	if (!main) return;
	const target = main.querySelector<HTMLElement>('.studio > section, h1') ?? main;
	target.tabIndex = -1;
	target.focus({ preventScroll });
}
