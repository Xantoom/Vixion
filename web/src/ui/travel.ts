import type { MouseEvent } from 'react';

/**
 * Names what was pressed for the page change, so that it travels to where the next page shows it: a streamer's
 * picture to the top of their page, a recording's to the player. See `::view-transition-group` in app.css.
 */
export function travel(name: 'face' | 'film') {
	return (event: MouseEvent<HTMLElement>) => {
		const pressed = event.currentTarget;
		const from = pressed.closest('.pic') ?? (pressed.closest('.channel') ?? pressed).querySelector('.x-avatar');
		// Two of the same name on a page would cancel the whole transition.
		if (!(from instanceof HTMLElement) || document.querySelector(name === 'face' ? '.who-face' : '.travels-film'))
			return;
		from.style.viewTransitionName = name;
		setTimeout(() => {
			from.style.viewTransitionName = '';
		}, 1000);
	};
}
