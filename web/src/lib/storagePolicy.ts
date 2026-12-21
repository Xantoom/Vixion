import type { Settings, StoragePreview } from './api';

export const GIB = 2 ** 30;

export function storageQuery(s: Settings) {
	return (
		'/settings/storage?' +
		new URLSearchParams({
			retention_days: String(s.retention_days),
			disk_reserve_gb: String(s.disk_reserve_gb),
			trim_on_low_space: String(s.trim_on_low_space),
		}).toString()
	);
}

export function storageImpact(p: StoragePreview) {
	const bytes = p.trim_bytes + p.expired_bytes;
	return { bytes, count: p.trim + p.expired, blocked: p.shortage > bytes };
}

export function needsReview(saved: Settings, draft: Settings) {
	return (
		(draft.retention_days !== 0 && (saved.retention_days === 0 || draft.retention_days < saved.retention_days)) ||
		(draft.trim_on_low_space && (!saved.trim_on_low_space || draft.disk_reserve_gb > saved.disk_reserve_gb))
	);
}
