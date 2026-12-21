-- UTC days. Keep aggregates after an archive expires, without retaining its title or ID.
CREATE TABLE viewing_days (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day INTEGER NOT NULL,
    streamer_id INTEGER NOT NULL REFERENCES streamers(id) ON DELETE CASCADE,
    game TEXT NOT NULL,
    watched_ms INTEGER NOT NULL,
    last_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, day, streamer_id, game)
) WITHOUT ROWID;
CREATE INDEX viewing_recent ON viewing_days(last_at);
CREATE INDEX viewing_day ON viewing_days(day);
CREATE INDEX viewing_channel ON viewing_days(streamer_id);

CREATE TABLE server_days (
    day INTEGER PRIMARY KEY,
    sampled_at INTEGER NOT NULL,
    free_bytes INTEGER,
    peak_memory INTEGER NOT NULL,
    peak_recordings INTEGER NOT NULL,
    peak_viewers INTEGER NOT NULL,
    received INTEGER NOT NULL,
    served INTEGER NOT NULL,
    receive_rate INTEGER,
    serve_rate INTEGER
);
