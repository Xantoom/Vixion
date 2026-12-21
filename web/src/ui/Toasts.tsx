import { useEffect } from 'react';
import { toast as show } from 'xantoom-design/js';
import { Toaster } from 'xantoom-design/react';
import { useT } from '@/i18n';

// Server alerts have their own lifetime. Keep one action result of each kind so repeated
// failures cannot bury a success or fill a phone screen with the same message.
type Tone = 'success' | 'danger';
const current = new Map<Tone, ReturnType<typeof show>>();
function result(message: string, tone: Tone) {
	const active = document.querySelectorAll(`.x-toaster .x-toast[data-tone="${tone}"]:not([data-closing]) > p`);
	if (Array.from(active).some((item) => item.textContent === message)) return;
	current.get(tone)?.dismiss();
	current.set(tone, show(message, { tone, timeout: tone === 'success' ? 3600 : 7000 }));
}

export const toast = {
	ok: (text: string) => {
		result(text, 'success');
	},
	error: (error: unknown) => {
		result(error instanceof Error ? error.message : String(error), 'danger');
	},
};

export function Toasts({ owner }: { owner?: number }) {
	const t = useT();
	useEffect(
		() => () => {
			for (const notification of current.values()) notification.dismiss();
			current.clear();
		},
		[owner],
	);
	return <Toaster label={t.common.notifications} closeLabel={t.common.close} />;
}
