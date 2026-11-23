-- Rentals family: applications, contracts, contract events, extension requests.
-- Depends on 0002 (listings) and 0003 (staff_assignments). Defines contracts(id)
-- and rental_applications(id), which reviews (0005) and viewings (0006) reference,
-- so both must apply after this file.

-- =========================================================
-- 1. ENUM TYPES
-- =========================================================

CREATE TYPE rental_application_status AS ENUM (
  'pending',
  'approved',
  'refused'
);

CREATE TYPE contract_status AS ENUM (
  'active',
  'cancelled',
  'completed',
  'deleted'  -- soft delete; the contract is no longer relevant, but the review may still be needed
);

CREATE TYPE extension_request_status AS ENUM (
  'pending',
  'approved',
  'refused'
);

CREATE TYPE contract_event_type AS ENUM (
  'created',
  'approved',
  'refused',
  'cancelled',
  'completed',
  'extension_requested',
  'extension_approved',
  'extension_refused'
);

-- =========================================================
-- 2. RENTAL APPLICATIONS
-- =========================================================

CREATE TABLE rental_applications (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  assignment_id         BIGINT,                                    -- 0003 work order; NULL = not yet dispatched
  user_id               BIGINT NOT NULL,                           -- the applicant; 0001 users(user_id)
  status                rental_application_status NOT NULL DEFAULT 'pending',
  listing_id            BIGINT NOT NULL,                           -- 0002 listings(id)
  requested_start       timestamptz NOT NULL,                      -- requested lease start
  requested_end         timestamptz NOT NULL,                      -- requested lease end

  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_rental_applications_assignment
    FOREIGN KEY (assignment_id) REFERENCES staff_assignments (assignment_id) ON DELETE SET NULL,
  CONSTRAINT fk_rental_applications_listing
    FOREIGN KEY (listing_id) REFERENCES listings (id) ON DELETE CASCADE,
  CONSTRAINT fk_rental_applications_user
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE,

  -- Uniques
  CONSTRAINT uq_rental_applications_assignment
    UNIQUE (assignment_id),                     -- one work item per work order; NULLs do not collide

  -- Checks
    CONSTRAINT chk_rental_applications_window
      CHECK (requested_start < requested_end)
    
);

CREATE TRIGGER trg_rental_applications_updated_at
  BEFORE UPDATE ON rental_applications
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();   -- defined in 0001

-- =========================================================
-- 3. CONTRACTS
-- =========================================================

CREATE TABLE contracts (
  id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status                  contract_status NOT NULL DEFAULT 'active',
  rental_application_id   BIGINT NOT NULL,         -- the rental application that produced this contract
  planned_start           timestamptz NOT NULL,
  planned_end             timestamptz NOT NULL,
  actual_move_in          timestamptz,
  actual_move_out         timestamptz,
  deposit_amount          NUMERIC(10,2) NOT NULL,
  agreed_rent             NUMERIC(10,2) NOT NULL,
  confirmed_at            timestamptz NOT NULL DEFAULT now(),
  contract_terms          TEXT NOT NULL,           -- the terms of the contract, as a JSON object
  updated_at              timestamptz NOT NULL DEFAULT now(),
  created_at              timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_contracts_rental_application
    FOREIGN KEY (rental_application_id) REFERENCES rental_applications (id) ON DELETE RESTRICT,   -- a contract is evidence of a rental application, so the application cannot be deleted

  -- Uniques
  CONSTRAINT uq_contracts_rental_application
    UNIQUE (rental_application_id),             -- one contract per rental application

  -- Checks
  CONSTRAINT chk_contracts_window
    CHECK (planned_start < planned_end),
  CONSTRAINT chk_contracts_deposit
    CHECK (deposit_amount >= 0),
  CONSTRAINT chk_contracts_rent
    CHECK (agreed_rent >= 0)
);

CREATE TRIGGER trg_contracts_updated_at
  BEFORE UPDATE ON contracts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();   -- defined in 0001

CREATE INDEX idx_contracts_rental_application
  ON contracts (rental_application_id);

CREATE INDEX idx_contracts_status
  ON contracts (status);

-- =========================================================
-- 4. CONTRACT EVENTS
-- =========================================================

CREATE TABLE contract_events (
  event_id    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contract_id BIGINT NOT NULL,
  event_type  contract_event_type NOT NULL,
  event_time  timestamptz NOT NULL DEFAULT now(),
  note        TEXT,

  -- Foreign Keys
  CONSTRAINT fk_contract_events_contract
    FOREIGN KEY (contract_id) REFERENCES contracts (id) ON DELETE CASCADE
);

-- =========================================================
-- 5. EXTENSION REQUESTS
-- =========================================================

CREATE TABLE extension_requests (
  request_id    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contract_id   BIGINT NOT NULL,
  requested_end timestamptz NOT NULL,
  status        extension_request_status NOT NULL DEFAULT 'pending',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_extension_requests_contract
    FOREIGN KEY (contract_id) REFERENCES contracts (id) ON DELETE CASCADE

  -- requested_end must be later than contracts.planned_end. A CHECK cannot contain a
  -- subquery, so the service (or a trigger) enforces it.
);

CREATE TRIGGER trg_extension_requests_updated_at
  BEFORE UPDATE ON extension_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();   -- defined in 0001
