-- Personal lists never change the retention policy of the shared recording.
CREATE TABLE library (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    stream_id INTEGER NOT NULL REFERENCES streams(id) ON DELETE CASCADE,
    favorite INTEGER NOT NULL DEFAULT 0,
    later INTEGER NOT NULL DEFAULT 0,
    position_ms INTEGER,
    watched_at INTEGER,
    PRIMARY KEY (user_id, stream_id)
) WITHOUT ROWID;
CREATE INDEX library_stream ON library(stream_id);
CREATE INDEX library_history ON library(user_id, watched_at DESC);
CREATE INDEX streams_library ON streams(started_at DESC, part DESC, id DESC) WHERE status != 'recording';
