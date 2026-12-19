-- Google OAuth: display snapshot of provider email + last use timestamp.
ALTER TABLE oauth_accounts
  ADD COLUMN provider_email citext,
  ADD COLUMN last_used_at   timestamptz;

-- Supports the daily purge of stale pending_verification accounts.
CREATE INDEX idx_users_pending_created
  ON users (created_at)
  WHERE account_status = 'pending_verification';
