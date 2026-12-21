-- What a channel records and keeps, as JSON; NULL follows the general settings.
ALTER TABLE streamers ADD COLUMN rules TEXT;
