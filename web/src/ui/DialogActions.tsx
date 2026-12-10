import { Trash2 } from 'lucide-react';
import { Button } from 'xantoom-design/react';
import { useT } from '@/i18n';

/**
 * The buttons of a dialog that edits something, the same everywhere: cancel and save at the end, and at the start, a
 * delete when there is something to delete (its icon alone on a phone, so the three share one row).
 */
export function DialogActions({
	formId,
	busy,
	creating = false,
	onCancel,
	remove,
}: {
	/** The form the save button sends: it sits outside of it, in the dialog's fixed footer. */
	formId: string;
	busy: boolean;
	creating?: boolean;
	onCancel: () => void;
	remove?: { label: string; onClick: () => void };
}) {
	const t = useT();
	return (
		<>
			{remove ? (
				<Button variant="ghost" className="text-danger -ms-4 me-auto" onClick={remove.onClick}>
					<Trash2 size={16} />
					<span className="max-sm:sr-only">{remove.label}</span>
				</Button>
			) : null}
			<Button variant="ghost" onClick={onCancel}>
				{t.common.cancel}
			</Button>
			<Button type="submit" form={formId} variant="primary" busy={busy}>
				{creating ? t.common.create : t.common.save}
			</Button>
		</>
	);
}
