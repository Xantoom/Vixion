-- When someone deleted the recording: it stays a day in the trash, then goes for good.
ALTER TABLE streams ADD COLUMN trashed_at INTEGER;
CREATE INDEX streams_trashed ON streams(trashed_at) WHERE trashed_at IS NOT NULL;
-- What people see: every query that lists, counts or plays recordings reads this one.
CREATE VIEW shown_streams AS SELECT * FROM streams WHERE trashed_at IS NULL;
