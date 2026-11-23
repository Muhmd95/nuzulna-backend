
-- Reviews family: a review superclass with property and person subtypes.
-- Depends on 0001-identity.sql (users) and 0006-rentals.sql (contracts).
-- Must apply after 0006.
-- Subtype disjointness is application-enforced: review_id is server-generated and a
-- review + exactly one subtype row are written in one transaction.
-- contract_id is the REVIEWER's contract. contracts has no user_id, so the ownership
-- join is contracts -> rental_applications.user_id = reviews.reviewer_id. Property
-- reviews stop there; person reviews also need the reviewed user on an overlapping
-- contract for the same apartment.

-- =========================================================
-- 1. REVIEWS (superclass)
-- =========================================================

CREATE TABLE reviews (
  review_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reviewer_id BIGINT NOT NULL DEFAULT -1,           -- supplier = 0001 users(user_id); -1 = deleted-user sentinel
  rating      NUMERIC(2,1) NOT NULL,                -- overall score, 1.0 .. 5.0
  comment     TEXT,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  -- ON DELETE SET DEFAULT needs the sentinel row users(user_id = -1) to exist.
  CONSTRAINT fk_reviews_reviewer
    FOREIGN KEY (reviewer_id) REFERENCES users (user_id) ON DELETE SET DEFAULT,

  -- Checks
  CONSTRAINT chk_reviews_rating
    CHECK (rating BETWEEN 1.0 AND 5.0)
);
-- user table must be seeded with this
-- INSERT INTO users (user_id, user_name, email, role_type, account_status)
-- OVERRIDING SYSTEM VALUE
-- VALUES (-1, 'deleted_user', 'deleted@nuzulna.invalid', 'standard', 'deactivated');

CREATE INDEX idx_reviews_reviewer
  ON reviews (reviewer_id);

CREATE TRIGGER trg_reviews_updated_at
  BEFORE UPDATE ON reviews
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();   -- defined in 0001

-- =========================================================
-- 2. PROPERTY REVIEW (subtype)
-- =========================================================

CREATE TABLE property_reviews (
  review_id          BIGINT PRIMARY KEY,
  contract_id        BIGINT NOT NULL,               -- the reviewer's contract; Rentals contracts(id)
  condition_rating   SMALLINT,
  accuracy_rating    SMALLINT,
  cleanliness_rating SMALLINT,
  noise_rating       SMALLINT,

  -- Foreign Keys
  CONSTRAINT fk_property_reviews_reviews
    FOREIGN KEY (review_id)
    REFERENCES reviews (review_id) ON DELETE CASCADE,            -- child dies with its parent
  CONSTRAINT fk_property_reviews_contract
    FOREIGN KEY (contract_id) 
    REFERENCES contracts (id) ON DELETE RESTRICT,   -- a reviewed stay is evidence, forces soft delete on contracts
  
  -- Uniques
  CONSTRAINT uq_property_reviews_contract
    UNIQUE (contract_id),                           -- one property review per reviewer contract

  -- Checks
  CONSTRAINT chk_property_reviews_condition
    CHECK (condition_rating   BETWEEN 1 AND 5),
  CONSTRAINT chk_property_reviews_accuracy
    CHECK (accuracy_rating    BETWEEN 1 AND 5),
  CONSTRAINT chk_property_reviews_cleanliness
    CHECK (cleanliness_rating BETWEEN 1 AND 5),
  CONSTRAINT chk_property_reviews_noise
    CHECK (noise_rating       BETWEEN 1 AND 5)
);


-- =========================================================
-- 3. PERSON REVIEW (subtype)
-- =========================================================
-- One review of a person per reviewer contract. contract_id is the reviewer's own
-- contract; the DB does not verify the pair ever shared the apartment.

CREATE TABLE person_reviews (
  review_id             BIGINT PRIMARY KEY,
  reviewed_user_id      BIGINT NOT NULL,            -- IS ABOUT (person)
  contract_id           BIGINT NOT NULL,            -- the reviewer's contract; Rentals contracts(id)
  communication_rating  SMALLINT,
  respect_rating        SMALLINT,
  cleanliness_rating    SMALLINT,
  rules_adherence_rating SMALLINT,

  -- Foreign Keys
  CONSTRAINT fk_person_reviews_reviews
    FOREIGN KEY (review_id)
    REFERENCES reviews (review_id) ON DELETE CASCADE,
  CONSTRAINT fk_person_reviews_target
    FOREIGN KEY (reviewed_user_id) REFERENCES users (user_id) ON DELETE CASCADE,  -- the review is useless if there is no user
  CONSTRAINT fk_person_reviews_contract
    FOREIGN KEY (contract_id) REFERENCES contracts (id) ON DELETE RESTRICT,   -- a reviewed stay is evidence, forces soft delete on contracts
  -- Uniques
  CONSTRAINT uq_person_reviews_target_contract
    UNIQUE (reviewed_user_id, contract_id),          -- one person review per reviewer contract
  -- Checks
  CONSTRAINT chk_person_reviews_communication
    CHECK (communication_rating   BETWEEN 1 AND 5),
  CONSTRAINT chk_person_reviews_respect
    CHECK (respect_rating         BETWEEN 1 AND 5),
  CONSTRAINT chk_person_reviews_cleanliness
    CHECK (cleanliness_rating     BETWEEN 1 AND 5),
  CONSTRAINT chk_person_reviews_rules
    CHECK (rules_adherence_rating BETWEEN 1 AND 5)
);

CREATE INDEX idx_person_reviews_target_user
  ON person_reviews (reviewed_user_id);
