-- A profile is the final account-completion step: `display_name` is required.
-- Guard against whitespace-only names at the database boundary.
ALTER TABLE profiles
  ADD CONSTRAINT chk_profiles_display_name_not_blank
  CHECK (btrim(display_name) <> '');

-- Backfill users who completed a profile before this trigger existed.
UPDATE users u
SET account_status = 'active'
WHERE u.account_status = 'incomplete_profile'
  AND EXISTS (
    SELECT 1
    FROM profiles p
    WHERE p.user_id = u.user_id
      AND btrim(p.display_name) <> ''
  );

CREATE OR REPLACE FUNCTION activate_user_on_profile_insert()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE users
  SET account_status = 'active'
  WHERE user_id = NEW.user_id
    AND account_status = 'incomplete_profile';

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_activate_user
  AFTER INSERT ON profiles
  FOR EACH ROW EXECUTE FUNCTION activate_user_on_profile_insert();
