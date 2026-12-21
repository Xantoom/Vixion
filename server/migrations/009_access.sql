-- Public references are independent of the cookie and its stored digest.
ALTER TABLE sessions ADD COLUMN public_id TEXT;
UPDATE sessions SET public_id = lower(hex(randomblob(16)));
CREATE UNIQUE INDEX sessions_public ON sessions(public_id);

-- Keep the actor's name when the account is later removed.
ALTER TABLE audit_log ADD COLUMN actor TEXT;
UPDATE audit_log SET actor = (SELECT username FROM users WHERE id = audit_log.user_id);
