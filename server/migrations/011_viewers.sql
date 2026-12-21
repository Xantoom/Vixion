-- Viewers on Twitch while recording, about once a minute, in playback time.
CREATE TABLE stream_viewers (
    stream_id INTEGER NOT NULL REFERENCES streams(id) ON DELETE CASCADE,
    at_ms INTEGER NOT NULL,
    viewers INTEGER NOT NULL,
    PRIMARY KEY (stream_id, at_ms)
) WITHOUT ROWID;
