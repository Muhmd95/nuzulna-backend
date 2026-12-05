-- Require national_id on all users (captured at registration; birth_date and gender
-- are derived from it in the application layer).

-- 1. Backfill the deleted-user sentinel (user_id = -1) with a reserved synthetic
--    national_id satisfying chk_users_national_id (^[23][0-9]{13}$).
UPDATE users
SET national_id = '20001018800011'
WHERE user_id = -1
  AND national_id IS NULL;

-- 2. Enforce NOT NULL on users.national_id and drop the now-redundant active check.
ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_active_requires_national_id,
  ALTER COLUMN national_id SET NOT NULL;
