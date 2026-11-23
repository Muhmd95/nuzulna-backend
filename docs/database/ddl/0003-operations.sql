-- Operations family: staff assignments and their audit events.
-- Depends on 0001-identity.sql (staff, moderators) and on 0002 for the ALTER at the
-- end (apartment_verifications). Apply after 0002.

-- =========================================================
-- 1. ENUM TYPES
-- =========================================================

CREATE TYPE assignment_priority AS ENUM ('low', 'normal', 'high', 'urgent');

-- Lifecycle of one work order. 'assigned' is the entry state.
CREATE TYPE assignment_work_status AS ENUM (
  'assigned',
  'accepted',
  'in_progress',
  'completed',
  'handed_over',
  'cancelled',
  'declined',
  'no_show'
);

-- Append-only audit vocabulary. 'created' is the first event of every assignment.
CREATE TYPE assignment_event_type AS ENUM (
  'created',
  'reassigned',
  'accepted',
  'started',
  'completed',
  'handed_over',
  'cancelled',
  'declined',
  'no_show',
  'note_added'
);

-- The six concern categories. Declaration order is the staff-UI group order
-- (verification first). Adding a value is possible with
-- ALTER TYPE ... ADD VALUE ... BEFORE/AFTER; reordering existing values is not —
-- treat this list as fixed vocabulary.
CREATE TYPE concern_type AS ENUM (
  'verification',
  'viewing',
  'application',
  'extension',
  'maintenance',
  'conversation'
);

-- =========================================================
-- 2. STAFF ASSIGNMENTS
-- =========================================================

CREATE TABLE staff_assignments (
  assignment_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  staff_id            UUID NOT NULL,                    -- assignee; public id from 0001 staff.staff_id
  assigned_by_mod_id  UUID,                             -- actor; NULL = system/auto-assignment
  concern_code        concern_type NOT NULL,            -- immutable after insert
  work_status         assignment_work_status NOT NULL DEFAULT 'assigned',
  priority            assignment_priority NOT NULL DEFAULT 'normal',
  scheduled_start     timestamptz,
  scheduled_end       timestamptz,
  due_at              timestamptz,
  assigned_at         timestamptz NOT NULL DEFAULT now(),  -- reset on reassignment
  accepted_at         timestamptz,
  started_at          timestamptz,
  completed_at        timestamptz,
  closed_at           timestamptz,
  closure_reason      text,
  notes               text,
  outcome_summary     text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  row_version         int NOT NULL DEFAULT 1,           -- optimistic locking, application-managed

  CONSTRAINT uq_staff_assignments_id_concern
    UNIQUE (assignment_id, concern_code),

  -- Foreign Keys
  CONSTRAINT fk_staff_assignments_staff
    FOREIGN KEY (staff_id) REFERENCES staff (staff_id) ON DELETE RESTRICT,   -- staff with history cannot be deleted
  CONSTRAINT fk_staff_assignments_assigned_by
    FOREIGN KEY (assigned_by_mod_id) REFERENCES moderators (moderator_id) ON DELETE SET NULL,

  -- Checks
  CONSTRAINT chk_staff_assignments_window
    CHECK (scheduled_start IS NULL OR scheduled_end IS NULL OR scheduled_end > scheduled_start),
  CONSTRAINT chk_staff_assignments_closed_at
    CHECK (closed_at IS NULL OR work_status NOT IN ('assigned', 'accepted', 'in_progress')),
  CONSTRAINT chk_staff_assignments_row_version
    CHECK (row_version > 0)
);

CREATE TRIGGER trg_staff_assignments_updated_at
  BEFORE UPDATE ON staff_assignments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();   -- defined in 0001

-- =========================================================
-- 3. ASSIGNMENT EVENTS
-- =========================================================

CREATE TABLE assignment_events (
  event_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  assignment_id  BIGINT NOT NULL,
  concern_code   concern_type NOT NULL,                 -- duplicated on purpose: validates the pair below
  event_type     assignment_event_type NOT NULL,
  from_status    assignment_work_status,
  to_status      assignment_work_status,
  from_staff_id  UUID,                                  -- descriptive; no FK so history survives staff deletion
  to_staff_id    UUID,
  actor_mod_id   UUID,                                  -- NULL = system action
  occurred_at    timestamptz NOT NULL DEFAULT now(),
  note           text,

  -- Foreign Keys
  CONSTRAINT fk_assignment_events_assignment
    FOREIGN KEY (assignment_id, concern_code)
    REFERENCES staff_assignments (assignment_id, concern_code) ON DELETE CASCADE,
  CONSTRAINT fk_assignment_events_actor
    FOREIGN KEY (actor_mod_id) REFERENCES moderators (moderator_id) ON DELETE SET NULL,

  -- Checks
  CONSTRAINT chk_assignment_events_reassigned
    CHECK (event_type <> 'reassigned' OR (from_staff_id IS NOT NULL AND to_staff_id IS NOT NULL)),
  CONSTRAINT chk_assignment_events_note_added
    CHECK (event_type <> 'note_added' OR note IS NOT NULL)
);

-- =========================================================
-- 4. PROPERTIES LINK
-- =========================================================
-- 0002 creates the column; this file owns the target table, so the FK lives here.
ALTER TABLE apartment_verifications
  ADD CONSTRAINT fk_apartment_verifications_assignment
  FOREIGN KEY (assignment_id)
  REFERENCES staff_assignments (assignment_id) ON DELETE SET NULL;
