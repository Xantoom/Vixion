-- Times refer to the playable part, after cuts. No end means a bookmark.
CREATE TABLE moments (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    stream_id INTEGER NOT NULL REFERENCES streams(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    note TEXT NOT NULL,
    start_ms INTEGER NOT NULL CHECK(start_ms >= 0),
    end_ms INTEGER CHECK(end_ms > start_ms)
);
CREATE INDEX moments_stream ON moments(stream_id, user_id, start_ms);
CREATE INDEX moments_user ON moments(user_id);
