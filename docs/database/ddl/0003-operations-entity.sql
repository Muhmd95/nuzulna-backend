-- Operations family — staff dispatch, assignments, assignment audit
-- Depends on 0001-user-entity.sql: staff_assignments references staff.staff_id and
-- moderators.moderator_id from that file, which are NOT redefined here.
-- Conventions match 0001: BIGINT identity PKs; unquoted snake_case identifiers; native ENUMs
-- for fixed vocabularies; named constraints; timestamptz everywhere; value-set validation lives
-- in the ENUM, not in CHECKs.
--
-- The seven concern tables (apartment_verifications, viewing_requests, rental_applications,
-- extension_requests, maintenance_requests, conversations, proposals) are owned by Properties /
-- Viewings / Rentals / Maintenance / Communication / Discovery and are NOT defined here.
-- Each of them must add these four things so the Operations link stays intact:
--   assignment_id  BIGINT NULL UNIQUE,                                -- NULL = unassigned queue
--   concern_code   concern_type NOT NULL DEFAULT '<its concern>',
--   CONSTRAINT chk_<table>_concern CHECK (concern_code = '<its concern>'),
--   CONSTRAINT fk_<table>_assignment
--     FOREIGN KEY (assignment_id, concern_code)
--     REFERENCES staff_assignments (assignment_id, concern_code);
-- The composite FK is what prevents a work item from pointing at an assignment of the wrong
-- concern; the UNIQUE is what keeps one work item per assignment.
--
-- Apply after 0001-user-entity.sql.

-- =========================================================
-- 1. ENUM TYPES
-- =========================================================

-- Declaration order IS the sort order. staff_assignments.priority is read with
-- ORDER BY priority DESC, which returns urgent -> low because PostgreSQL compares enums by
-- declaration order. Never cast to text before sorting.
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

-- The seven concern categories. Declaration order is the staff-UI group order
-- (verification first, proposal_check last). Adding a value is possible with
-- ALTER TYPE ... ADD VALUE ... BEFORE/AFTER; reordering existing values is not —
-- treat this list as fixed vocabulary.
CREATE TYPE concern_type AS ENUM (
  'verification',
  'viewing',
  'application',
  'extension',
  'maintenance',
  'conversation',
  'proposal_check'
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

  -- Composite target for every concern table's (assignment_id, concern_code) FK.
  -- Required by PostgreSQL even though assignment_id alone is already the PK.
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

-- My queue: one staff member's assignments grouped by concern, filtered by status.
CREATE INDEX idx_assignments_staff_queue
  ON staff_assignments (staff_id, concern_code, work_status, scheduled_start);

-- Dispatch queue: open work per concern, highest priority first.
CREATE INDEX idx_assignments_concern_queue
  ON staff_assignments (concern_code, work_status, priority, assigned_at);

-- Overlap / double-booking lookups by scheduled window.
CREATE INDEX idx_assignments_window
  ON staff_assignments (scheduled_start, scheduled_end);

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
    REFERENCES staff_assignments (assignment_id, concern_code) ON DELETE RESTRICT,
  CONSTRAINT fk_assignment_events_actor
    FOREIGN KEY (actor_mod_id) REFERENCES moderators (moderator_id) ON DELETE SET NULL,

  -- Checks
  CONSTRAINT chk_assignment_events_reassigned
    CHECK (event_type <> 'reassigned' OR (from_staff_id IS NOT NULL AND to_staff_id IS NOT NULL)),
  CONSTRAINT chk_assignment_events_note_added
    CHECK (event_type <> 'note_added' OR note IS NOT NULL)
);

-- Append-only. Insert in the same transaction as the assignment change it describes.
CREATE INDEX idx_assignment_events_assignment
  ON assignment_events (assignment_id, occurred_at);

-- Activity per concern over time.
CREATE INDEX idx_assignment_events_concern
  ON assignment_events (concern_code, occurred_at);

-- What one moderator did, newest first.
CREATE INDEX idx_assignment_events_actor
  ON assignment_events (actor_mod_id, occurred_at);
