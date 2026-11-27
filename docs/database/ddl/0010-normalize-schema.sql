-- Normalization pass: brings the entire schema to BCNF / 4NF.
-- Depends on 0001-identity.sql through 0009-flat-reviews.sql. Apply after 0009.
-- Existing user-data tables are empty, so columns are altered directly without
-- data backfill scripts.

-- =========================================================
-- 1. 1NF / 4NF: EXTRACT MULTIVALUED & JSON ATTRIBUTES
-- =========================================================

-- 1a. profiles.languages_spoken (languages[]) -> profile_languages
CREATE TABLE profile_languages (
  user_id  BIGINT NOT NULL,
  language languages NOT NULL,

  CONSTRAINT pk_profile_languages
    PRIMARY KEY (user_id, language),
  CONSTRAINT fk_profile_languages_profile
    FOREIGN KEY (user_id) REFERENCES profiles (user_id) ON DELETE CASCADE
);

-- Drop 1NF violation from profiles while keeping jsonb preferences with a GIN index
ALTER TABLE profiles
  DROP COLUMN languages_spoken;

CREATE INDEX idx_profiles_preference
  ON profiles USING gin (preferences jsonb_path_ops);

-- Drop unused admin permissions column
ALTER TABLE admins
  DROP COLUMN permissions;

-- Enforce JSON object shape on contracts.contract_terms and index with GIN
ALTER TABLE contracts
  ALTER COLUMN contract_terms TYPE jsonb USING contract_terms::jsonb,
  ADD CONSTRAINT chk_contracts_terms_object
    CHECK (jsonb_typeof(contract_terms) = 'object');

CREATE INDEX idx_contracts_terms
  ON contracts USING gin (contract_terms jsonb_path_ops);

-- =========================================================
-- 2. IDENTITY: NATIONAL ID CONSTRAINT & SUBTYPE DISJOINTNESS
-- =========================================================

ALTER TABLE users
  ALTER COLUMN account_status SET DEFAULT 'pending_verification';

ALTER TABLE users
  ADD CONSTRAINT chk_users_active_requires_national_id
    CHECK (account_status <> 'active' OR national_id IS NOT NULL);

DROP TABLE IF EXISTS students CASCADE;

ALTER TABLE landlords
  DROP CONSTRAINT fk_landlords_users_role,
  DROP CONSTRAINT chk_landlords_role,
  DROP COLUMN role_type,
  ADD CONSTRAINT fk_landlords_user
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE;

ALTER TABLE staff
  DROP CONSTRAINT fk_staff_users_role,
  DROP CONSTRAINT chk_staff_role,
  DROP COLUMN role_type,
  ADD CONSTRAINT fk_staff_user
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE;

ALTER TABLE moderators
  DROP CONSTRAINT fk_moderators_users_role,
  DROP CONSTRAINT chk_moderators_role,
  DROP COLUMN role_type,
  ADD CONSTRAINT fk_moderators_user
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE;

ALTER TABLE admins
  DROP CONSTRAINT fk_admins_users_role,
  DROP CONSTRAINT chk_admins_role,
  DROP COLUMN role_type,
  ADD CONSTRAINT fk_admins_user
    FOREIGN KEY (admin_id) REFERENCES users (user_id) ON DELETE CASCADE;

ALTER TABLE users
  DROP CONSTRAINT uq_users_id_role;

-- =========================================================
-- 3. PROPERTIES: REMOVE DUPLICATE RENT FROM ROOMS
-- =========================================================
-- Commercial pricing lives exclusively on listings.
ALTER TABLE rooms
  DROP CONSTRAINT chk_rooms_rent,
  DROP COLUMN rent;

-- =========================================================
-- 4. OPERATIONS: REMOVE TRANSITIVE concern_code
-- =========================================================

-- Drop duplicated concern_code on assignment_events (assignment_id -> concern_code)
ALTER TABLE assignment_events
  DROP CONSTRAINT fk_assignment_events_assignment,
  DROP COLUMN concern_code,
  ADD CONSTRAINT fk_assignment_events_assignment
    FOREIGN KEY (assignment_id) REFERENCES staff_assignments (assignment_id) ON DELETE CASCADE;

ALTER TABLE staff_assignments
  DROP CONSTRAINT uq_staff_assignments_id_concern;

-- =========================================================
-- 5. SUBTYPE DISJOINTNESS TRIGGERS
-- =========================================================

CREATE OR REPLACE FUNCTION enforce_subtype_disjointness()
RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  expected_role user_role_type := TG_ARGV[0]::user_role_type;
  target_user_id BIGINT;
  actual_role user_role_type;
BEGIN
  IF TG_TABLE_NAME = 'admins' THEN
    target_user_id := NEW.admin_id;
  ELSE
    target_user_id := NEW.user_id;
  END IF;

  SELECT role_type INTO actual_role
  FROM users
  WHERE user_id = target_user_id;

  IF actual_role IS DISTINCT FROM expected_role THEN
    RAISE EXCEPTION 'Disjointness violation: user % has role_type %, cannot insert into %',
      target_user_id, actual_role, TG_TABLE_NAME;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_landlords_disjoint
  BEFORE INSERT ON landlords
  FOR EACH ROW EXECUTE FUNCTION enforce_subtype_disjointness('landlord');

CREATE TRIGGER trg_staff_disjoint
  BEFORE INSERT ON staff
  FOR EACH ROW EXECUTE FUNCTION enforce_subtype_disjointness('staff');

CREATE TRIGGER trg_moderators_disjoint
  BEFORE INSERT ON moderators
  FOR EACH ROW EXECUTE FUNCTION enforce_subtype_disjointness('moderator');

CREATE TRIGGER trg_admins_disjoint
  BEFORE INSERT ON admins
  FOR EACH ROW EXECUTE FUNCTION enforce_subtype_disjointness('admin');
