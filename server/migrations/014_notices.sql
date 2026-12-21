-- How many people wrote in the chat, counted once the recording is over.
ALTER TABLE streams ADD COLUMN chatters INTEGER;
-- Whether its coming expiry was announced: once per recording.
ALTER TABLE streams ADD COLUMN expiry_announced INTEGER NOT NULL DEFAULT 0;
