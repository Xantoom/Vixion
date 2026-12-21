-- The colour the channel chose on Twitch, as #RRGGBB.
ALTER TABLE streamers ADD COLUMN color TEXT;
-- The cover of each category seen on air, by its name: recordings only keep the name.
CREATE TABLE categories (
    name    TEXT PRIMARY KEY,
    art_url TEXT NOT NULL
) WITHOUT ROWID;
