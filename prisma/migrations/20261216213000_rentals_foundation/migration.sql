-- Rentals foundation: schema adjustments, partial unique invariants, FK indexes,
-- availability functions, and B01 transactional exclusion trigger.

-- =========================================================
-- 1. EXPAND APPLICATION & EXTENSION STATUS ENUMS
-- =========================================================

ALTER TABLE rental_applications
  ALTER COLUMN status DROP DEFAULT;

ALTER TYPE rental_application_status RENAME TO rental_application_status_old;

CREATE TYPE rental_application_status AS ENUM (
  'pending',
  'landlord_approved',
  'approved',
  'refused',
  'withdrawn'
);

ALTER TABLE rental_applications
  ALTER COLUMN status TYPE rental_application_status
  USING status::text::rental_application_status;

ALTER TABLE rental_applications
  ALTER COLUMN status SET DEFAULT 'pending';

DROP TYPE rental_application_status_old;

ALTER TABLE extension_requests
  ALTER COLUMN status DROP DEFAULT;

ALTER TYPE extension_request_status RENAME TO extension_request_status_old;

CREATE TYPE extension_request_status AS ENUM (
  'pending',
  'landlord_approved',
  'approved',
  'refused',
  'withdrawn'
);

ALTER TABLE extension_requests
  ALTER COLUMN status TYPE extension_request_status
  USING status::text::extension_request_status;

ALTER TABLE extension_requests
  ALTER COLUMN status SET DEFAULT 'pending';

DROP TYPE extension_request_status_old;

-- =========================================================
-- 2. TABLE ALTERATIONS
-- =========================================================

-- 2a. rental_applications: add nullable decision/applicant note
ALTER TABLE rental_applications
  ADD COLUMN note TEXT;

-- 2b. contracts: store contract_terms as plain TEXT, drop unused move-in/out & redundant index
DROP INDEX IF EXISTS idx_contracts_terms;
DROP INDEX IF EXISTS idx_contracts_rental_application;

ALTER TABLE contracts
  DROP CONSTRAINT IF EXISTS chk_contracts_terms_object;

ALTER TABLE contracts
  ALTER COLUMN contract_terms TYPE TEXT USING contract_terms::text;

ALTER TABLE contracts
  DROP COLUMN IF EXISTS actual_move_in,
  DROP COLUMN IF EXISTS actual_move_out;

-- 2c. contract_events: record optional actor_user_id
ALTER TABLE contract_events
  ADD COLUMN actor_user_id BIGINT;

ALTER TABLE contract_events
  ADD CONSTRAINT fk_contract_events_actor
    FOREIGN KEY (actor_user_id) REFERENCES users (user_id) ON DELETE SET NULL;

-- 2d. extension_requests: add nullable note & staff assignment link
ALTER TABLE extension_requests
  ADD COLUMN note TEXT,
  ADD COLUMN assignment_id BIGINT;

ALTER TABLE extension_requests
  ADD CONSTRAINT fk_extension_requests_assignment
    FOREIGN KEY (assignment_id) REFERENCES staff_assignments (assignment_id) ON DELETE SET NULL;

ALTER TABLE extension_requests
  ADD CONSTRAINT uq_extension_requests_assignment
    UNIQUE (assignment_id);

-- =========================================================
-- 3. PARTIAL UNIQUE CONSTRAINTS & ESSENTIAL FK INDEXES
-- =========================================================

CREATE UNIQUE INDEX uq_rental_applications_open_user_listing
  ON rental_applications (user_id, listing_id)
  WHERE status IN ('pending', 'landlord_approved');

CREATE UNIQUE INDEX uq_extension_requests_open_contract
  ON extension_requests (contract_id)
  WHERE status IN ('pending', 'landlord_approved');

CREATE INDEX idx_rental_applications_user
  ON rental_applications (user_id);

CREATE INDEX idx_rental_applications_listing
  ON rental_applications (listing_id);

CREATE INDEX idx_contract_events_contract_time
  ON contract_events (contract_id, event_time DESC);

CREATE INDEX idx_extension_requests_contract
  ON extension_requests (contract_id);

-- =========================================================
-- 4. AVAILABILITY FUNCTIONS & B01 ENFORCEMENT TRIGGER
-- =========================================================

CREATE OR REPLACE FUNCTION is_listing_available(
  p_listing_id BIGINT,
  p_start TIMESTAMPTZ,
  p_end TIMESTAMPTZ,
  p_exclude_contract_id BIGINT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_apartment_id BIGINT;
  v_rental_mode rental_mode;
  v_room_number INTEGER;
BEGIN
  IF p_start IS NULL OR p_end IS NULL OR p_start >= p_end THEN
    RETURN FALSE;
  END IF;

  SELECT l.apartment_id, l.rental_mode, l.room_number
  INTO v_apartment_id, v_rental_mode, v_room_number
  FROM listings l
  WHERE l.id = p_listing_id;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  RETURN NOT EXISTS (
    SELECT 1
    FROM contracts c
    JOIN rental_applications ra ON ra.id = c.rental_application_id
    JOIN listings l ON l.id = ra.listing_id
    WHERE l.apartment_id = v_apartment_id
      AND c.status = 'active'
      AND (p_exclude_contract_id IS NULL OR c.id <> p_exclude_contract_id)
      AND c.planned_start < p_end
      AND p_start < c.planned_end
      AND (
        v_rental_mode = 'whole'
        OR l.rental_mode = 'whole'
        OR l.room_number = v_room_number
      )
  );
END;
$$;

CREATE OR REPLACE FUNCTION get_unavailable_listing_ids(
  p_listing_ids BIGINT[],
  p_start TIMESTAMPTZ,
  p_end TIMESTAMPTZ
)
RETURNS TABLE (listing_id BIGINT)
LANGUAGE sql
STABLE
AS $$
  SELECT DISTINCT target.id AS listing_id
  FROM listings target
  JOIN listings active_listing
    ON active_listing.apartment_id = target.apartment_id
  JOIN rental_applications ra
    ON ra.listing_id = active_listing.id
  JOIN contracts c
    ON c.rental_application_id = ra.id
  WHERE p_start IS NOT NULL
    AND p_end IS NOT NULL
    AND p_start < p_end
    AND target.id = ANY(COALESCE(p_listing_ids, ARRAY[]::BIGINT[]))
    AND c.status = 'active'
    AND c.planned_start < p_end
    AND p_start < c.planned_end
    AND (
      target.rental_mode = 'whole'
      OR active_listing.rental_mode = 'whole'
      OR active_listing.room_number = target.room_number
    );
$$;

CREATE OR REPLACE FUNCTION enforce_contract_availability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_listing_id BIGINT;
  v_apartment_id BIGINT;
BEGIN
  IF NEW.status = 'active' THEN
    SELECT ra.listing_id, l.apartment_id
    INTO v_listing_id, v_apartment_id
    FROM rental_applications ra
    JOIN listings l ON l.id = ra.listing_id
    WHERE ra.id = NEW.rental_application_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Rental application % or its listing not found for contract availability check',
        NEW.rental_application_id;
    END IF;

    PERFORM pg_advisory_xact_lock(v_apartment_id);

    IF NOT is_listing_available(v_listing_id, NEW.planned_start, NEW.planned_end, NEW.id) THEN
      RAISE EXCEPTION 'Listing % is unavailable for [% , %)',
        v_listing_id, NEW.planned_start, NEW.planned_end
        USING ERRCODE = '23P01',
              CONSTRAINT = 'trg_contracts_enforce_availability';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_contracts_enforce_availability
  BEFORE INSERT OR UPDATE OF status, planned_start, planned_end ON contracts
  FOR EACH ROW
  EXECUTE FUNCTION enforce_contract_availability();
