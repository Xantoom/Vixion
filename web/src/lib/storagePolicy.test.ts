import { test, expect } from 'bun:test';
import type { Settings, StoragePreview } from './api';
import { needsReview, storageImpact, storageQuery } from './storagePolicy';

const saved = { retention_days: 30, disk_reserve_gb: 5, trim_on_low_space: true } as Settings;

test('only policies that can remove more recordings need confirmation', () => {
	const forever = { ...saved, retention_days: 0 };
	const manual = { ...saved, trim_on_low_space: false };
	expect(needsReview(saved, forever)).toBe(false);
	expect(needsReview(forever, saved)).toBe(true);
	expect(needsReview(saved, { ...saved, retention_days: 7 })).toBe(true);
	expect(needsReview(saved, { ...saved, disk_reserve_gb: 10 })).toBe(true);
	expect(needsReview(manual, { ...manual, disk_reserve_gb: 10 })).toBe(false);
	expect(needsReview(manual, saved)).toBe(true);
});

test('preview URL contains only policy inputs', () => {
	expect(storageQuery({ ...saved, webhook_url: 'private' })).toBe(
		'/settings/storage?retention_days=30&disk_reserve_gb=5&trim_on_low_space=true',
	);
});

test('combined removals cover the shortage exactly or leave a deficit', () => {
	const preview = { trim: 2, trim_bytes: 83, expired: 1, expired_bytes: 17, shortage: 100 } as StoragePreview;
	expect(storageImpact(preview)).toEqual({ count: 3, bytes: 100, blocked: false });
	expect(storageImpact({ ...preview, shortage: 101 }).blocked).toBe(true);
});
