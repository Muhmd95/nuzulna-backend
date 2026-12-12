-- Remove deprecated student role/artifacts and normalize accommodation_proposals.proposed_rent.

-- =========================================================
-- 1. NORMALIZE ACCOMMODATION PROPOSALS (DROP proposed_rent)
-- =========================================================
-- Proposals link a landlord's published listing to a housing-wanted post;
-- rent is always sourced live from listings.rent to avoid drift.

ALTER TABLE accommodation_proposals
  DROP CONSTRAINT IF EXISTS chk_accommodation_proposals_rent,
  DROP COLUMN IF EXISTS proposed_rent;

-- =========================================================
-- 2. REMOVE DEPRECATED student ROLE FROM user_role_type
-- =========================================================

UPDATE users
SET role_type = 'standard'
WHERE role_type = 'student';

ALTER TABLE users
  ALTER COLUMN role_type DROP DEFAULT;

ALTER TYPE user_role_type RENAME TO user_role_type_old;

CREATE TYPE user_role_type AS ENUM (
  'standard',
  'landlord',
  'staff',
  'moderator',
  'admin'
);

ALTER TABLE users
  ALTER COLUMN role_type TYPE user_role_type
  USING role_type::text::user_role_type;

ALTER TABLE users
  ALTER COLUMN role_type SET DEFAULT 'standard';

DROP TYPE user_role_type_old;

-- Rebind enforce_subtype_disjointness() to the recreated user_role_type enum.
CREATE OR REPLACE FUNCTION enforce_subtype_disjointness()
RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  expected_role user_role_type := TG_ARGV[0]::user_role_type;
  target_user_id BIGINT;
  actual_role user_role_type;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'landlords'  THEN target_user_id := NEW.landlord_id;
    WHEN 'staff'      THEN target_user_id := NEW.staff_id;
    WHEN 'moderators' THEN target_user_id := NEW.moderator_id;
    WHEN 'admins'     THEN target_user_id := NEW.admin_id;
  END CASE;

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

-- =========================================================
-- 3. REMOVE student_university_email FROM verification_purpose
-- =========================================================

DELETE FROM verification_tokens
WHERE purpose = 'student_university_email';

ALTER TYPE verification_purpose RENAME TO verification_purpose_old;

CREATE TYPE verification_purpose AS ENUM (
  'account_email',
  'password_reset'
);

ALTER TABLE verification_tokens
  ALTER COLUMN purpose TYPE verification_purpose
  USING purpose::text::verification_purpose;

DROP TYPE verification_purpose_old;

-- =========================================================
-- 4. DROP ORPHANED student_verification_status & can_verify_students
-- =========================================================

DROP TYPE IF EXISTS student_verification_status;

ALTER TABLE moderators
  DROP COLUMN IF EXISTS can_verify_students;
