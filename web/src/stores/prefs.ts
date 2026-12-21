import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Locale } from '@/i18n';

export type Theme = 'system' | 'light' | 'dark';

/** What one person prefers on this device: kept in the browser. */
interface Prefs {
	theme: Theme;
	/** Null follows the account, then the browser. */
	locale: Locale | null;
	volume: number;
	muted: boolean;
	compressor: boolean;
	chatWidth: 'auto' | 'compact' | 'wide';
	chatSize: 'small' | 'normal' | 'large';
	hideBots: boolean;
	hideCommands: boolean;
	/** Accounts whose messages are left out of the chat. */
	hidePeople: string[];
	set: (changes: Partial<Omit<Prefs, 'set'>>) => void;
}

export const usePrefs = create<Prefs>()(
	persist(
		(set) => ({
			theme: 'system',
			locale: null,
			volume: 1,
			muted: false,
			compressor: false,
			chatWidth: 'auto',
			chatSize: 'normal',
			hideBots: false,
			hideCommands: false,
			hidePeople: [],
			set: (changes) => {
				set(changes);
			},
		}),
		{
			name: 'vixion.prefs',
			partialize: (state) => ({
				theme: state.theme,
				locale: state.locale,
				volume: state.volume,
				muted: state.muted,
				compressor: state.compressor,
				chatWidth: state.chatWidth,
				chatSize: state.chatSize,
				hideBots: state.hideBots,
				hideCommands: state.hideCommands,
				hidePeople: state.hidePeople,
			}),
		},
	),
);
