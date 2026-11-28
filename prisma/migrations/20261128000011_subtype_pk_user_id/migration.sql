-- Unify role subtype primary keys with users(user_id) BIGINT (matching admins.admin_id).
-- Tables are empty, so columns are replaced directly without backfill.

-- 1. Drop downstream FKs & dependent check/index before altering column types
ALTER TABLE apartments
  DROP CONSTRAINT fk_apartments_landlord,
  DROP COLUMN landlord_id,
  ADD COLUMN landlord_id BIGINT NOT NULL;

ALTER TABLE staff_assignments
  DROP CONSTRAINT fk_staff_assignments_staff,
  DROP CONSTRAINT fk_staff_assignments_assigned_by,
  DROP COLUMN staff_id,
  DROP COLUMN assigned_by_mod_id,
  ADD COLUMN staff_id BIGINT NOT NULL,
  ADD COLUMN assigned_by_mod_id BIGINT;

ALTER TABLE assignment_events
  DROP CONSTRAINT fk_assignment_events_actor,
  DROP CONSTRAINT chk_assignment_events_reassigned,
  DROP COLUMN from_staff_id,
  DROP COLUMN to_staff_id,
  DROP COLUMN actor_mod_id,
  ADD COLUMN from_staff_id BIGINT,
  ADD COLUMN to_staff_id BIGINT,
  ADD COLUMN actor_mod_id BIGINT;

-- 2. Replace (user_id + UUID) on landlords, staff, moderators with <subtype>_id BIGINT PK -> users(user_id)
ALTER TABLE landlords
  DROP CONSTRAINT fk_landlords_user,
  DROP CONSTRAINT uq_landlords_landlord_id,
  DROP CONSTRAINT landlords_pkey,
  DROP COLUMN user_id,
  DROP COLUMN landlord_id,
  ADD COLUMN landlord_id BIGINT PRIMARY KEY,
  ADD CONSTRAINT fk_landlords_user
    FOREIGN KEY (landlord_id) REFERENCES users (user_id) ON DELETE CASCADE;

ALTER TABLE staff
  DROP CONSTRAINT fk_staff_user,
  DROP CONSTRAINT uq_staff_staff_id,
  DROP CONSTRAINT staff_pkey,
  DROP COLUMN user_id,
  DROP COLUMN staff_id,
  ADD COLUMN staff_id BIGINT PRIMARY KEY,
  ADD CONSTRAINT fk_staff_user
    FOREIGN KEY (staff_id) REFERENCES users (user_id) ON DELETE CASCADE;

ALTER TABLE moderators
  DROP CONSTRAINT fk_moderators_user,
  DROP CONSTRAINT uq_moderators_moderator_id,
  DROP CONSTRAINT moderators_pkey,
  DROP COLUMN user_id,
  DROP COLUMN moderator_id,
  ADD COLUMN moderator_id BIGINT PRIMARY KEY,
  ADD CONSTRAINT fk_moderators_user
    FOREIGN KEY (moderator_id) REFERENCES users (user_id) ON DELETE CASCADE;

-- 3. Re-add downstream FKs, index, and check constraint
ALTER TABLE apartments
  ADD CONSTRAINT fk_apartments_landlord
    FOREIGN KEY (landlord_id) REFERENCES landlords (landlord_id) ON DELETE CASCADE;

CREATE INDEX idx_apartments_landlord
  ON apartments (landlord_id);

ALTER TABLE staff_assignments
  ADD CONSTRAINT fk_staff_assignments_staff
    FOREIGN KEY (staff_id) REFERENCES staff (staff_id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_staff_assignments_assigned_by
    FOREIGN KEY (assigned_by_mod_id) REFERENCES moderators (moderator_id) ON DELETE SET NULL;

ALTER TABLE assignment_events
  ADD CONSTRAINT fk_assignment_events_actor
    FOREIGN KEY (actor_mod_id) REFERENCES moderators (moderator_id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_assignment_events_reassigned
    CHECK (event_type <> 'reassigned' OR (from_staff_id IS NOT NULL AND to_staff_id IS NOT NULL));

-- 4. Update disjointness trigger to read <subtype>_id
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
