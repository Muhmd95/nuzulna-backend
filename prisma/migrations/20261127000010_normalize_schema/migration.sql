-- Normalization pass: brings the entire schema to BCNF / 4NF.
-- Depends on 20261123000001 through 20261126000009. Apply after 0009.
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

-- 1b. profiles.preferences (jsonb) -> profile_preferences
CREATE TABLE profile_preferences (
  user_id          BIGINT NOT NULL,
  preference_key   TEXT NOT NULL,
  preference_value TEXT NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT pk_profile_preferences
    PRIMARY KEY (user_id, preference_key),
  CONSTRAINT fk_profile_preferences_profile
    FOREIGN KEY (user_id) REFERENCES profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT chk_profile_preferences_key
    CHECK (char_length(btrim(preference_key)) > 0)
);

CREATE TRIGGER trg_profile_preferences_updated_at
  BEFORE UPDATE ON profile_preferences
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Drop 1NF violations and cached derived rating_value from profiles
ALTER TABLE profiles
  DROP CONSTRAINT chk_profiles_rating_range,
  DROP COLUMN languages_spoken,
  DROP COLUMN preferences,
  DROP COLUMN rating_value;

-- 1c. admins.permissions (admin_permission[]) -> admin_permissions
CREATE TABLE admin_permissions (
  admin_id   BIGINT NOT NULL,
  permission admin_permission NOT NULL,

  CONSTRAINT pk_admin_permissions
    PRIMARY KEY (admin_id, permission),
  CONSTRAINT fk_admin_permissions_admin
    FOREIGN KEY (admin_id) REFERENCES admins (admin_id) ON DELETE CASCADE
);

ALTER TABLE admins
  DROP COLUMN permissions;

-- 1d. contracts.contract_terms (TEXT storing JSON) -> contract_terms
CREATE TABLE contract_terms (
  contract_id BIGINT NOT NULL,
  term_key    TEXT NOT NULL,
  term_value  TEXT NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT pk_contract_terms
    PRIMARY KEY (contract_id, term_key),
  CONSTRAINT fk_contract_terms_contract
    FOREIGN KEY (contract_id) REFERENCES contracts (id) ON DELETE CASCADE,
  CONSTRAINT chk_contract_terms_key
    CHECK (char_length(btrim(term_key)) > 0)
);

CREATE TRIGGER trg_contract_terms_updated_at
  BEFORE UPDATE ON contract_terms
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE contracts
  DROP COLUMN contract_terms;

-- =========================================================
-- 2. IDENTITY: NATIONAL ID EXTRACTION & SUBTYPE DISJOINTNESS
-- =========================================================

-- 2a. Move national_id to user_national_ids so it is a total candidate key
--     without nullable transitive dependencies (national_id -> birth_date, gender)
CREATE TABLE user_national_ids (
  user_id     BIGINT PRIMARY KEY,
  national_id VARCHAR(14) NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_user_national_ids_user
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE,
  CONSTRAINT uq_user_national_ids_national_id
    UNIQUE (national_id),
  CONSTRAINT chk_user_national_ids_format
    CHECK (national_id ~ '^[23][0-9]{13}$')
);

CREATE TRIGGER trg_user_national_ids_updated_at
  BEFORE UPDATE ON user_national_ids
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE users
  DROP CONSTRAINT uq_users_national_id,
  DROP CONSTRAINT chk_users_national_id,
  DROP COLUMN national_id;

-- Enforce non-duplication between users.(birth_date, gender) and user_national_ids
CREATE OR REPLACE FUNCTION sync_user_demographics_on_national_id() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE users
  SET birth_date = NULL,
      gender     = NULL
  WHERE user_id = NEW.user_id
    AND (birth_date IS NOT NULL OR gender IS NOT NULL);
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_user_national_ids_clear_demographics
  AFTER INSERT OR UPDATE ON user_national_ids
  FOR EACH ROW EXECUTE FUNCTION sync_user_demographics_on_national_id();

CREATE OR REPLACE FUNCTION prevent_redundant_user_demographics() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.birth_date IS NOT NULL OR NEW.gender IS NOT NULL)
     AND EXISTS (SELECT 1 FROM user_national_ids WHERE user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'birth_date and gender are derived from user_national_ids for user %', NEW.user_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_users_prevent_redundant_demographics
  BEFORE INSERT OR UPDATE OF birth_date, gender ON users
  FOR EACH ROW EXECUTE FUNCTION prevent_redundant_user_demographics();

-- 2b. Remove constant role_type columns from subtype tables and enforce
--     disjoint specialization via constraint triggers
ALTER TABLE students
  DROP CONSTRAINT fk_students_users_role,
  DROP CONSTRAINT chk_students_role,
  DROP COLUMN role_type,
  ADD CONSTRAINT fk_students_user
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE;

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

CREATE OR REPLACE FUNCTION enforce_subtype_role() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  target_user_id BIGINT;
  actual_role    user_role_type;
  expected_role  user_role_type := TG_ARGV[0]::user_role_type;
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
    RAISE EXCEPTION 'User % has role_type %, expected % for table %',
      target_user_id, actual_role, expected_role, TG_TABLE_NAME
      USING ERRCODE = '23503';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_students_role_subtype
  AFTER INSERT OR UPDATE ON students
  DEFERRABLE INITIALLY IMMEDIATE
  FOR EACH ROW EXECUTE FUNCTION enforce_subtype_role('student');

CREATE CONSTRAINT TRIGGER trg_landlords_role_subtype
  AFTER INSERT OR UPDATE ON landlords
  DEFERRABLE INITIALLY IMMEDIATE
  FOR EACH ROW EXECUTE FUNCTION enforce_subtype_role('landlord');

CREATE CONSTRAINT TRIGGER trg_staff_role_subtype
  AFTER INSERT OR UPDATE ON staff
  DEFERRABLE INITIALLY IMMEDIATE
  FOR EACH ROW EXECUTE FUNCTION enforce_subtype_role('staff');

CREATE CONSTRAINT TRIGGER trg_moderators_role_subtype
  AFTER INSERT OR UPDATE ON moderators
  DEFERRABLE INITIALLY IMMEDIATE
  FOR EACH ROW EXECUTE FUNCTION enforce_subtype_role('moderator');

CREATE CONSTRAINT TRIGGER trg_admins_role_subtype
  AFTER INSERT OR UPDATE ON admins
  DEFERRABLE INITIALLY IMMEDIATE
  FOR EACH ROW EXECUTE FUNCTION enforce_subtype_role('admin');

CREATE OR REPLACE FUNCTION prevent_orphan_subtype_on_role_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  has_conflict BOOLEAN := false;
BEGIN
  IF NEW.role_type = OLD.role_type THEN
    RETURN NULL;
  END IF;

  CASE OLD.role_type
    WHEN 'student' THEN
      SELECT EXISTS (SELECT 1 FROM students WHERE user_id = OLD.user_id) INTO has_conflict;
    WHEN 'landlord' THEN
      SELECT EXISTS (SELECT 1 FROM landlords WHERE user_id = OLD.user_id) INTO has_conflict;
    WHEN 'staff' THEN
      SELECT EXISTS (SELECT 1 FROM staff WHERE user_id = OLD.user_id) INTO has_conflict;
    WHEN 'moderator' THEN
      SELECT EXISTS (SELECT 1 FROM moderators WHERE user_id = OLD.user_id) INTO has_conflict;
    WHEN 'admin' THEN
      SELECT EXISTS (SELECT 1 FROM admins WHERE admin_id = OLD.user_id) INTO has_conflict;
    ELSE
      has_conflict := false;
  END CASE;

  IF has_conflict THEN
    RAISE EXCEPTION 'Cannot change role_type of user % from % while subtype row exists',
      OLD.user_id, OLD.role_type
      USING ERRCODE = '23503';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_users_prevent_role_mismatch
  AFTER UPDATE OF role_type ON users
  DEFERRABLE INITIALLY IMMEDIATE
  FOR EACH ROW EXECUTE FUNCTION prevent_orphan_subtype_on_role_change();

-- =========================================================
-- 3. PROPERTIES: LOCATIONS, DERIVED FIELDS & LISTINGS
-- =========================================================

-- 3a. Extract geographic/building address attributes out of apartments to remove
--     (latitude, longitude) -> (city, neighborhood, street_address)
CREATE TABLE locations (
  location_id    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  neighborhood   VARCHAR(100) NOT NULL,
  city           VARCHAR(100) NOT NULL,
  street_address VARCHAR(255) NOT NULL,
  latitude       NUMERIC(10,8) NOT NULL,
  longitude      NUMERIC(11,8) NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT uq_locations_coordinates
    UNIQUE (latitude, longitude),
  CONSTRAINT chk_locations_coordinates
    CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
);

CREATE TRIGGER trg_locations_updated_at
  BEFORE UPDATE ON locations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE apartments
  ADD COLUMN location_id BIGINT NOT NULL,
  ADD CONSTRAINT fk_apartments_location
    FOREIGN KEY (location_id) REFERENCES locations (location_id) ON DELETE RESTRICT,
  DROP CONSTRAINT chk_apartments_coordinates,
  DROP CONSTRAINT chk_apartments_bedrooms,
  DROP CONSTRAINT chk_apartments_rating,
  DROP COLUMN neighborhood,
  DROP COLUMN city,
  DROP COLUMN street_address,
  DROP COLUMN latitude,
  DROP COLUMN longitude,
  DROP COLUMN bedroom_count,
  DROP COLUMN rating;

CREATE INDEX idx_apartments_location
  ON apartments (location_id);

-- 3b. Drop constant capacity (= 1) and duplicate rent from rooms
--     (commercial pricing lives exclusively on listings)
ALTER TABLE rooms
  DROP CONSTRAINT chk_rooms_capacity,
  DROP CONSTRAINT chk_rooms_rent,
  DROP COLUMN capacity,
  DROP COLUMN rent;

-- 3c. Drop redundant rental_mode from listings (room_number -> rental_mode)
ALTER TABLE listings
  DROP CONSTRAINT chk_listings_room_mode,
  DROP COLUMN rental_mode;

DROP TYPE rental_mode;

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
