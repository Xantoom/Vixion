import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { defaults, type Notices } from '@/lib/events';
import { useMe } from '@/lib/session';

interface Store {
	accounts: Record<number, Notices>;
	change: (id: number, patch: Partial<Notices>) => void;
}

const useStore = create<Store>()(
	persist(
		(set) => ({
			accounts: {},
			change: (id, patch) => {
				set(({ accounts }) => ({
					accounts: { ...accounts, [id]: { ...(accounts[id] ?? defaults), ...patch } },
				}));
			},
		}),
		{ name: 'vixion.notices' },
	),
);

export function useNotices() {
	const { id } = useMe();
	const prefs = useStore((state) => state.accounts[id] ?? defaults);
	const change = useStore((state) => state.change);
	return [
		prefs,
		(patch: Partial<Notices>) => {
			change(id, patch);
		},
	] as const;
}
