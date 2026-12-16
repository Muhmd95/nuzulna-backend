-- Viewings in Rentals: expand viewing_request_status, add notes, replace
-- 1:1 application unique constraint with open-request partial unique index,
-- and add FK + keyset pagination indexes on viewing_requests.

-- =========================================================
-- 1. EXPAND VIEWING_REQUEST_STATUS ENUM
-- =========================================================

ALTER TABLE viewing_requests
  ALTER COLUMN status DROP DEFAULT;

ALTER TYPE viewing_request_status RENAME TO viewing_request_status_old;

CREATE TYPE viewing_request_status AS ENUM (
  'pending',
  'landlord_approved',
  'approved',
  'refused',
  'cancelled'
);

ALTER TABLE viewing_requests
  ALTER COLUMN status TYPE viewing_request_status
  USING status::text::viewing_request_status;

ALTER TABLE viewing_requests
  ALTER COLUMN status SET DEFAULT 'pending';

DROP TYPE viewing_request_status_old;

-- =========================================================
-- 2. TABLE ALTERATIONS
-- =========================================================

ALTER TABLE viewing_requests
  ADD COLUMN note TEXT;

ALTER TABLE viewing_appointments
  ADD COLUMN note TEXT;

-- =========================================================
-- 3. PARTIAL UNIQUE INDEX & QUERY INDEXES
-- =========================================================

ALTER TABLE viewing_requests
  DROP CONSTRAINT uq_viewing_requests_rental_application;

CREATE UNIQUE INDEX uq_viewing_requests_open_application
  ON viewing_requests (rental_application_id)
  WHERE status IN ('pending', 'landlord_approved', 'approved');

CREATE INDEX idx_viewing_requests_application
  ON viewing_requests (rental_application_id);

CREATE INDEX idx_viewing_requests_created_keyset
  ON viewing_requests (created_at DESC, id DESC);

CREATE INDEX idx_viewing_requests_status_created
  ON viewing_requests (status, created_at DESC, id DESC);
