-- Require national_id on all users (captured at registration; birth_date and gender
-- are derived from it in the application layer).

-- 2. Enforce NOT NULL on users.national_id and drop the now-redundant active check.
ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_active_requires_national_id,
  ALTER COLUMN national_id SET NOT NULL;
