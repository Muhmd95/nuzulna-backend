-- Verification family: split the pre-inspection request from the inspection
-- report, and normalize appointment primary keys to the owning request.
-- Depends on 0002 (apartments, apartment_verifications), 0003
-- (staff_assignments) and 0006 (viewing_appointments). Apply after 0006.

-- =========================================================
-- 1. ENUM TYPES
-- =========================================================

CREATE TYPE verification_request_status AS ENUM (
  'pending',    -- landlord submitted; waiting in moderator dashboard
  'assigned',   -- moderator attached a staff assignment
  'completed',  -- staff submitted the inspection report
  'cancelled'   -- withdrawn/aborted before completion
);

-- =========================================================
-- 2. VERIFICATION REQUESTS
-- =========================================================

CREATE TABLE verification_requests (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  apartment_id   BIGINT NOT NULL,
  assignment_id  BIGINT,                                    -- NULL until a moderator dispatches
  status         verification_request_status NOT NULL DEFAULT 'pending',
  requested_date timestamptz,                               -- landlord's preferred inspection date
  notes          text,                                      -- access instructions, etc.
  cancelled_at   timestamptz,
  cancel_reason  text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_verification_requests_apartment
    FOREIGN KEY (apartment_id) REFERENCES apartments (id) ON DELETE CASCADE,
  CONSTRAINT fk_verification_requests_assignment
    FOREIGN KEY (assignment_id) REFERENCES staff_assignments (assignment_id) ON DELETE SET NULL,

  -- Uniques
  CONSTRAINT uq_verification_requests_assignment
    UNIQUE (assignment_id),                     -- one work item per work order; NULLs do not collide

  -- Checks
  CONSTRAINT chk_verification_requests_assigned
    CHECK (status <> 'assigned' OR assignment_id IS NOT NULL),
  CONSTRAINT chk_verification_requests_cancelled
    CHECK (status <> 'cancelled' OR cancelled_at IS NOT NULL)
);

CREATE INDEX idx_verification_requests_apartment
  ON verification_requests (apartment_id);


CREATE TRIGGER trg_verification_requests_updated_at
  BEFORE UPDATE ON verification_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();   -- defined in 0001

-- =========================================================
-- 3. APARTMENT VERIFICATIONS (reshape the existing table)
-- =========================================================
-- The request now owns apartment_id and assignment_id; the inspection keeps
-- only the report. The table is empty, so columns can become NOT NULL directly.

ALTER TABLE apartment_verifications
  DROP CONSTRAINT fk_apartment_verifications_assignment,
  DROP CONSTRAINT uq_apartment_verifications_assignment,
  DROP CONSTRAINT chk_apartment_verifications_result,
  DROP CONSTRAINT fk_apartment_verifications_apartment;

DROP INDEX idx_apartment_verifications_apartment;

ALTER TABLE apartment_verifications
  DROP COLUMN assignment_id,
  DROP COLUMN apartment_id,
  DROP COLUMN id,
  ADD COLUMN request_id BIGINT NOT NULL,
  ALTER COLUMN verification_date SET NOT NULL,
  ALTER COLUMN result SET NOT NULL;

ALTER TABLE apartment_verifications
  ADD CONSTRAINT fk_apartment_verifications_request
    FOREIGN KEY (request_id) REFERENCES verification_requests (id) ON DELETE CASCADE,
  ADD CONSTRAINT pk_apartment_verifications PRIMARY KEY (request_id);


-- =========================================================
-- 4. VIEWING APPOINTMENTS (same PK normalization)
-- =========================================================
-- An appointment is identified by its request, so request_id becomes the
-- primary key instead of the surrogate id. The unique constraint on request_id
-- is replaced by the PK (both are one-to-one on the same column).

ALTER TABLE viewing_appointments
  DROP CONSTRAINT uq_viewing_appointments_request;

ALTER TABLE viewing_appointments
  DROP COLUMN id;

ALTER TABLE viewing_appointments
  ADD CONSTRAINT pk_viewing_appointments PRIMARY KEY (request_id);
