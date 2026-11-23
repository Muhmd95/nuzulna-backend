-- Viewings family: a viewing request tied to a rental application, and its appointment.
-- Depends on 0003 (staff_assignments) and on the Rentals rental_applications table,
-- which is not defined here. Apply after 0003.

-- =========================================================
-- 1. ENUM TYPES
-- =========================================================

CREATE TYPE viewing_request_status AS ENUM (
  'pending',
  'approved',
  'refused',
  'cancelled'
);

CREATE TYPE appointment_outcome AS ENUM (
  'completed',
  'no_show',
  'cancelled'
);


-- =========================================================
-- 2. VIEWING REQUESTS
-- =========================================================

CREATE TABLE viewing_requests (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  assignment_id         BIGINT,                                    -- 0003 work order; NULL = not yet dispatched
  status                viewing_request_status NOT NULL DEFAULT 'pending',
  rental_application_id BIGINT NOT NULL,                           -- Rentals rental_applications(id)
  requested_time        timestamptz NOT NULL,                      -- the applicant's requested time

  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_viewing_requests_assignment
    FOREIGN KEY (assignment_id) REFERENCES staff_assignments (assignment_id) ON DELETE SET NULL,
  CONSTRAINT fk_viewing_requests_rental_application
    FOREIGN KEY (rental_application_id) REFERENCES rental_applications (id) ON DELETE CASCADE,

  -- Uniques
  CONSTRAINT uq_viewing_requests_assignment
    UNIQUE (assignment_id),                     -- one work item per work order; NULLs do not collide
  CONSTRAINT uq_viewing_requests_rental_application
    UNIQUE (rental_application_id)              -- one viewing request per rental application
);

CREATE TRIGGER trg_viewing_requests_updated_at
  BEFORE UPDATE ON viewing_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();   -- defined in 0001

-- =========================================================
-- 3. VIEWING APPOINTMENTS
-- =========================================================

CREATE TABLE viewing_appointments (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id      BIGINT NOT NULL,                -- 0005 viewing_requests(id)
  scheduled_start timestamptz NOT NULL,           -- the scheduled start
  scheduled_end   timestamptz NOT NULL,           -- the scheduled end
  outcome         appointment_outcome,            -- NULL = not yet completed

  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_viewing_appointments_request
    FOREIGN KEY (request_id) REFERENCES viewing_requests (id) ON DELETE CASCADE,

  -- Uniques
  CONSTRAINT uq_viewing_appointments_request
    UNIQUE (request_id),                        -- one appointment per viewing request

  -- Checks
  CONSTRAINT chk_viewing_appointments_window
    CHECK (scheduled_start < scheduled_end)
);

CREATE TRIGGER trg_viewing_appointments_updated_at
  BEFORE UPDATE ON viewing_appointments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
