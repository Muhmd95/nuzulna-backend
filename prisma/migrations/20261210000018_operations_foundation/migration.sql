-- Operations foundation: staff specialization, moderator scope removal,
-- unified event actor, lifecycle enum cleanup, operational indexes, and real-time staff views.

-- =========================================================
-- 1. STAFF SPECIALIZATION (field vs office)
-- =========================================================

CREATE TYPE staff_type AS ENUM ('field', 'office');

ALTER TABLE staff
  ADD COLUMN staff_type staff_type NOT NULL DEFAULT 'field';

CREATE INDEX idx_staff_status_type
  ON staff (status, staff_type);

-- =========================================================
-- 2. REMOVE MODERATOR SCOPE (moderators have full access)
-- =========================================================

ALTER TABLE moderators
  DROP COLUMN scope;

DROP TYPE moderation_scope_type;

-- =========================================================
-- 3. ASSIGNMENT EVENTS & WORK STATUS CLEANUP
-- =========================================================

-- Replace actor_mod_id (moderators only) with actor_user_id (moderator, staff, or NULL for system).
ALTER TABLE assignment_events
  DROP CONSTRAINT fk_assignment_events_actor,
  DROP COLUMN actor_mod_id,
  ADD COLUMN actor_user_id BIGINT,
  ADD CONSTRAINT fk_assignment_events_actor
    FOREIGN KEY (actor_user_id) REFERENCES users (user_id) ON DELETE SET NULL;

-- Drop dependent check constraints before recreating assignment_event_type without note_added and handed_over.
ALTER TABLE assignment_events
  DROP CONSTRAINT chk_assignment_events_note_added,
  DROP CONSTRAINT chk_assignment_events_reassigned;

ALTER TYPE assignment_event_type RENAME TO assignment_event_type_old;

CREATE TYPE assignment_event_type AS ENUM (
  'created',
  'reassigned',
  'accepted',
  'started',
  'completed',
  'cancelled',
  'declined',
  'no_show'
);

ALTER TABLE assignment_events
  ALTER COLUMN event_type TYPE assignment_event_type
  USING event_type::text::assignment_event_type;

DROP TYPE assignment_event_type_old;

ALTER TABLE assignment_events
  ADD CONSTRAINT chk_assignment_events_reassigned
    CHECK (event_type <> 'reassigned' OR (from_staff_id IS NOT NULL AND to_staff_id IS NOT NULL));

-- Recreate assignment_work_status without handed_over.
ALTER TABLE staff_assignments
  DROP CONSTRAINT chk_staff_assignments_closed_at,
  ALTER COLUMN work_status DROP DEFAULT;

ALTER TYPE assignment_work_status RENAME TO assignment_work_status_old;

CREATE TYPE assignment_work_status AS ENUM (
  'assigned',
  'accepted',
  'in_progress',
  'completed',
  'cancelled',
  'declined',
  'no_show'
);

ALTER TABLE staff_assignments
  ALTER COLUMN work_status TYPE assignment_work_status
  USING work_status::text::assignment_work_status,
  ALTER COLUMN work_status SET DEFAULT 'assigned';

ALTER TABLE assignment_events
  ALTER COLUMN from_status TYPE assignment_work_status
  USING from_status::text::assignment_work_status,
  ALTER COLUMN to_status TYPE assignment_work_status
  USING to_status::text::assignment_work_status;

DROP TYPE assignment_work_status_old;

ALTER TABLE staff_assignments
  ADD CONSTRAINT chk_staff_assignments_closed_at
    CHECK (closed_at IS NULL OR work_status NOT IN ('assigned', 'accepted', 'in_progress'));

-- =========================================================
-- 4. OPERATIONAL & KEYSET PAGINATION INDEXES
-- =========================================================

CREATE INDEX idx_staff_assignments_created_keyset
  ON staff_assignments (created_at DESC, assignment_id DESC);

CREATE INDEX idx_staff_assignments_staff_status
  ON staff_assignments (staff_id, work_status);

CREATE INDEX idx_staff_assignments_mod_status
  ON staff_assignments (assigned_by_mod_id, work_status, created_at DESC, assignment_id DESC);

CREATE INDEX idx_staff_assignments_concern_status
  ON staff_assignments (concern_code, work_status);

CREATE INDEX idx_staff_assignments_staff_schedule
  ON staff_assignments (staff_id, scheduled_start, scheduled_end)
  WHERE scheduled_start IS NOT NULL;

CREATE INDEX idx_assignment_events_assignment_time
  ON assignment_events (assignment_id, occurred_at DESC, event_id DESC);

-- =========================================================
-- 5. REAL-TIME STAFF VIEWS (Moderator vs Admin)
-- =========================================================

-- Moderator operational directory: excludes sensitive HR/PII columns (salary, hire_date, national_id).
CREATE OR REPLACE VIEW v_moderator_staff_directory AS
SELECT
  s.staff_id,
  u.user_name,
  u.email,
  u.phone_number,
  p.display_name,
  p.profile_picture_url,
  s.job_title,
  s.staff_type,
  s.working_hours,
  s.status AS staff_status,
  u.account_status,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status IN ('assigned', 'accepted', 'in_progress')
  )::int AS active_assignments_count,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status = 'in_progress'
  )::int AS in_progress_count,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status = 'completed'
      AND sa.completed_at >= date_trunc('day', now())
  )::int AS completed_today_count,
  u.created_at,
  s.updated_at
FROM staff s
INNER JOIN users u ON u.user_id = s.staff_id
LEFT JOIN profiles p ON p.user_id = s.staff_id
LEFT JOIN staff_assignments sa ON sa.staff_id = s.staff_id
GROUP BY
  s.staff_id,
  u.user_name,
  u.email,
  u.phone_number,
  p.display_name,
  p.profile_picture_url,
  s.job_title,
  s.staff_type,
  s.working_hours,
  s.status,
  u.account_status,
  u.created_at,
  s.updated_at;

-- Admin HR & performance overview: includes salary, hire_date, national_id, and total task metrics.
CREATE OR REPLACE VIEW v_admin_staff_overview AS
SELECT
  s.staff_id,
  u.user_name,
  u.email,
  u.phone_number,
  u.national_id,
  p.display_name,
  s.job_title,
  s.staff_type,
  s.salary,
  s.hire_date,
  s.working_hours,
  s.status AS staff_status,
  u.account_status,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status IN ('assigned', 'accepted', 'in_progress')
  )::int AS active_assignments_count,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status = 'completed'
  )::int AS total_completed_count,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status = 'declined'
  )::int AS total_declined_count,
  u.created_at,
  s.updated_at
FROM staff s
INNER JOIN users u ON u.user_id = s.staff_id
LEFT JOIN profiles p ON p.user_id = s.staff_id
LEFT JOIN staff_assignments sa ON sa.staff_id = s.staff_id
GROUP BY
  s.staff_id,
  u.user_name,
  u.email,
  u.phone_number,
  u.national_id,
  p.display_name,
  s.job_title,
  s.staff_type,
  s.salary,
  s.hire_date,
  s.working_hours,
  s.status,
  u.account_status,
  u.created_at,
  s.updated_at;
