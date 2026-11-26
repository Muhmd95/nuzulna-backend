-- Reviews family: flatten the REVIEW superclass into its two subtypes.
-- Depends on 0001 (users) and 0004 (contracts). Apply after 0008.
--
-- The superclass carried rating, comment, created_at and updated_at; they now
-- live on each subtype, so a review is a single row in property_reviews or
-- person_reviews with no parent table.
--
-- reviewer_id is intentionally not stored: the author is derived from
-- contract_id -> contracts.rental_application_id -> rental_applications.user_id.
-- contracts.rental_application_id is ON DELETE RESTRICT, so a user with a
-- contract (and therefore a review) cannot be hard-deleted; the deleted-user
-- sentinel is no longer needed on review rows.
--
-- Self-review is application-enforced (B04): without reviewer_id the database
-- cannot compare the author with reviewed_user_id.
--
-- The three review tables are empty, so this rebuild loses no data. On any
-- environment that already holds reviews, this would delete them.

DROP TABLE person_reviews;
DROP TABLE property_reviews;
DROP TABLE reviews;

-- =========================================================
-- 1. PROPERTY REVIEW
-- =========================================================

CREATE TABLE property_reviews (
  review_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contract_id        BIGINT NOT NULL,                      -- the reviewer's contract; Rentals contracts(id)
  rating             NUMERIC(2,1) NOT NULL,                -- overall score, 1.0 .. 5.0
  comment            TEXT,
  condition_rating   SMALLINT,
  accuracy_rating    SMALLINT,
  cleanliness_rating SMALLINT,
  noise_rating       SMALLINT,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_property_reviews_contract
    FOREIGN KEY (contract_id) REFERENCES contracts (id) ON DELETE RESTRICT,   -- a reviewed stay is evidence, forces soft delete on contracts

  -- Uniques
  CONSTRAINT uq_property_reviews_contract
    UNIQUE (contract_id),                           -- one property review per reviewer contract

  -- Checks
  CONSTRAINT chk_property_reviews_rating
    CHECK (rating BETWEEN 1.0 AND 5.0),
  CONSTRAINT chk_property_reviews_condition
    CHECK (condition_rating   BETWEEN 1 AND 5),
  CONSTRAINT chk_property_reviews_accuracy
    CHECK (accuracy_rating    BETWEEN 1 AND 5),
  CONSTRAINT chk_property_reviews_cleanliness
    CHECK (cleanliness_rating BETWEEN 1 AND 5),
  CONSTRAINT chk_property_reviews_noise
    CHECK (noise_rating       BETWEEN 1 AND 5)
);

-- uq_property_reviews_contract already creates an index on contract_id.

CREATE TRIGGER trg_property_reviews_updated_at
  BEFORE UPDATE ON property_reviews
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();   -- defined in 0001

-- =========================================================
-- 2. PERSON REVIEW
-- =========================================================
-- One review of a person per reviewer contract. contract_id is the reviewer's own
-- contract; the DB does not verify the pair ever shared the apartment.

CREATE TABLE person_reviews (
  review_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reviewed_user_id       BIGINT NOT NULL,                  -- IS ABOUT (person)
  contract_id            BIGINT NOT NULL,                  -- the reviewer's contract; Rentals contracts(id)
  rating                 NUMERIC(2,1) NOT NULL,            -- overall score, 1.0 .. 5.0
  comment                TEXT,
  communication_rating   SMALLINT,
  respect_rating         SMALLINT,
  cleanliness_rating     SMALLINT,
  rules_adherence_rating SMALLINT,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_person_reviews_target
    FOREIGN KEY (reviewed_user_id) REFERENCES users (user_id) ON DELETE CASCADE,  -- the review is useless if there is no user
  CONSTRAINT fk_person_reviews_contract
    FOREIGN KEY (contract_id) REFERENCES contracts (id) ON DELETE RESTRICT,   -- a reviewed stay is evidence, forces soft delete on contracts

  -- Uniques
  CONSTRAINT uq_person_reviews_target_contract
    UNIQUE (reviewed_user_id, contract_id),          -- one person review per reviewer contract

  -- Checks
  CONSTRAINT chk_person_reviews_rating
    CHECK (rating BETWEEN 1.0 AND 5.0),
  CONSTRAINT chk_person_reviews_communication
    CHECK (communication_rating   BETWEEN 1 AND 5),
  CONSTRAINT chk_person_reviews_respect
    CHECK (respect_rating         BETWEEN 1 AND 5),
  CONSTRAINT chk_person_reviews_cleanliness
    CHECK (cleanliness_rating     BETWEEN 1 AND 5),
  CONSTRAINT chk_person_reviews_rules
    CHECK (rules_adherence_rating BETWEEN 1 AND 5)
);

CREATE INDEX idx_person_reviews_contract
  ON person_reviews (contract_id);
-- uq_person_reviews_target_contract already serves reviewed_user_id lookups,
-- so the old idx_person_reviews_target_user is intentionally not recreated.

CREATE TRIGGER trg_person_reviews_updated_at
  BEFORE UPDATE ON person_reviews
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
