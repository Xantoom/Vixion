import { useBlocker } from '@tanstack/react-router';
import { Check, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { type ReactNode, useEffectEvent, useLayoutEffect } from 'react';
import { Button, Dialog, type DialogProps, useConfirm } from '@/components/ui';
import { useT } from '@/i18n';

type EditorProps = Pick<DialogProps, 'open' | 'onClose' | 'title' | 'description' | 'icon' | 'size'> & {
	formId: string;
	edited: boolean;
	busy: boolean;
	creating?: boolean;
	onCancel: () => void;
	remove?: { label: string; onClick: () => void };
	children: ReactNode;
};

/** A shared exit path for Cancel, Escape and the native dialog close form. A successful save
 * closes directly, without asking whether to discard the changes that were just saved. */
export function FormDialog({ formId, edited, busy, creating, onCancel, remove, children, ...dialog }: EditorProps) {
	const t = useT();
	const [question, ask] = useConfirm();
	const discard = async () =>
		!edited ||
		(await ask({
			title: t.settings.discard,
			confirm: t.settings.leave,
			cancel: t.common.keepEditing,
			icon: <TriangleAlert />,
			tone: 'danger',
		}));
	const protect = dialog.open && edited && !busy;
	useBlocker({ disabled: !protect, enableBeforeUnload: protect, shouldBlockFn: async () => !(await discard()) });
	const cancel = async () => {
		if (!busy && (await discard())) onCancel();
	};
	// Capture the native cancel before the design system starts its exit transition.
	const requestClose = useEffectEvent((event: Event) => {
		if (event.target !== event.currentTarget) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		void cancel();
	});
	useLayoutEffect(() => {
		const modal = document.getElementById(formId)?.closest('dialog');
		const handle = (event: Event) => {
			requestClose(event);
		};
		modal?.addEventListener('cancel', handle, true);
		return () => {
			modal?.removeEventListener('cancel', handle, true);
			// Xantoom shares one tooltip across the page and moves it inside the active dialog.
			// Keep it connected when React unmounts the editor.
			const tip = modal?.querySelector('.x-tooltip');
			if (tip) document.body.append(tip);
		};
	}, [formId]);
	return (
		<>
			<Dialog
				{...dialog}
				tone="accent"
				aria-busy={busy}
				closedby={busy ? 'none' : edited ? 'closerequest' : 'any'}
				closeLabel={t.common.close}
				onSubmitCapture={(event) => {
					const form = event.target;
					if (!(form instanceof HTMLFormElement) || form.closest('[role="dialog"]') !== event.currentTarget)
						return;
					if (form.method !== 'dialog' && !busy) return;
					event.preventDefault();
					event.stopPropagation();
					if (form.method === 'dialog') void cancel();
				}}
				actions={
					<>
						{remove ? (
							<Button
								variant="ghost"
								className="text-danger -ms-3 me-auto"
								data-tip={remove.label}
								disabled={busy}
								onClick={remove.onClick}
							>
								<Trash2 size={16} />
								<span className="max-sm:sr-only">{remove.label}</span>
							</Button>
						) : null}
						<Button variant="ghost" disabled={busy} onClick={() => void cancel()}>
							{t.common.cancel}
						</Button>
						<Button
							type="submit"
							form={formId}
							variant="primary"
							busy={busy}
							disabled={!edited && !creating}
						>
							{creating ? (
								<Plus className="max-sm:hidden" size={16} />
							) : (
								<Check className="max-sm:hidden" size={16} />
							)}
							{creating ? t.common.create : t.common.save}
						</Button>
					</>
				}
			>
				{children}
			</Dialog>
			{question}
		</>
	);
}
