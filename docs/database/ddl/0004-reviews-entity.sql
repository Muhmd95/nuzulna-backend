-- Reviews family — shared-tenancy evidence (stays) and the disjoint review hierarchy
-- Depends on 0001-user-entity.sql (users) and 0002-department-entity.sql (apartments, contracts).
-- Those tables are NOT redefined here: the mock users / apartments / rental_contracts tables from
-- the dbdiagram draft are removed and every reference points at the real columns instead.
--
-- Name mapping from the dbdiagram draft:
--   rental_contracts.contract_id  ->  contracts.id
--   apartments.apartment_id       ->  apartments.id
--   users.user_id                 ->  users.user_id   (unchanged)
--
-- This file supersedes apartment_reviews from 0002-department-entity.sql. property_reviews is the
-- same idea rebuilt on the review superclass; remove apartment_reviews when 0002 is finalised.
--
-- Conventions match 0001-0003: BIGINT identity PKs; unquoted snake_case identifiers; native ENUMs
-- for fixed vocabularies; named constraints; timestamptz everywhere.
--
-- Disjoint-subtype pattern (same as users/students/landlords in 0001): the parent carries the
-- discriminator, each child repeats it, and the composite FK (id, kind) -> parent(id, kind) plus a
-- CHECK pins the child to its own kind. Insert order is parent first, then child, one transaction.

-- =========================================================
-- 1. ENUM TYPES
-- =========================================================

-- Disjoint-subtype discriminator: a review is either about a property or about a person.
CREATE TYPE review_type AS ENUM ('property', 'person');

-- =========================================================
-- 2. STAYS
-- =========================================================
-- Evidence that two tenants occupied the same apartment during an overlapping period.
-- A person review is only allowed against a recorded stay, so this table is the
-- eligibility proof for reviews about people.

-- belongs to the rental module
-- CREATE TABLE stays (
--   stay_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
--   apartment_id  BIGINT NOT NULL,                    -- supplier = 0002 apartments(id)
--   contract_1_id BIGINT NOT NULL,                    -- canonical order: contract_1_id < contract_2_id
--   contract_2_id BIGINT NOT NULL,
--   overlap_start date NOT NULL,                      -- first shared day
--   overlap_end   date NOT NULL,                      -- last shared day
--   overlap_days  INT NOT NULL,                       -- application-computed; inclusive day count
--   created_at    timestamptz NOT NULL DEFAULT now(),

--   -- Foreign Keys
--   CONSTRAINT fk_stays_apartment
--     FOREIGN KEY (apartment_id) REFERENCES apartments (id) ON DELETE RESTRICT,
--   CONSTRAINT fk_stays_contract_1
--     FOREIGN KEY (contract_1_id) REFERENCES contracts (id) ON DELETE RESTRICT,
--   CONSTRAINT fk_stays_contract_2
--     FOREIGN KEY (contract_2_id) REFERENCES contracts (id) ON DELETE RESTRICT,

--   -- Uniques
--   CONSTRAINT uq_stays_contracts_pair
--     UNIQUE (contract_1_id, contract_2_id),          -- one stay per contract pair

--   -- Checks
--   CONSTRAINT chk_stays_pair_order
--     CHECK (contract_1_id < contract_2_id),          -- makes (A,B) and (B,A) the same stay
--   CONSTRAINT chk_stays_overlap
--     CHECK (overlap_end >= overlap_start),
--   CONSTRAINT chk_stays_overlap_days
--     CHECK (overlap_days >= 0)
-- );

-- CREATE INDEX idx_stays_apartment
--   ON stays (apartment_id);

-- =========================================================
-- 3. REVIEWS (superclass)
-- =========================================================

CREATE TABLE reviews (
  review_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reviewer_id BIGINT NOT NULL,                      -- supplier = 0001 users(user_id)
  review_kind review_type NOT NULL,                 -- disjoint discriminator: property | person
  rating      NUMERIC(2,1) NOT NULL,                -- overall score, 1.0 .. 5.0
  comment     TEXT,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_reviews_reviewer
    FOREIGN KEY (reviewer_id) REFERENCES users (user_id) ON DELETE SET NULL,   -- a deleted user reviews should remain

  -- Composite target for the two subtype FKs forces the disjointness
  CONSTRAINT uq_reviews_id_kind
    UNIQUE (review_id, review_kind),

  -- Checks
  CONSTRAINT chk_reviews_rating
    CHECK (rating BETWEEN 1.0 AND 5.0)
);

CREATE INDEX idx_reviews_reviewer
  ON reviews (reviewer_id);

CREATE TRIGGER trg_reviews_updated_at
  BEFORE UPDATE ON reviews
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();   -- defined in 0001

-- =========================================================
-- 4. PROPERTY REVIEW (subtype)
-- =========================================================
-- One review per contract: the tenant reviews the apartment they actually rented.

CREATE TABLE property_reviews (
  review_id          BIGINT PRIMARY KEY,
  review_kind        review_type NOT NULL DEFAULT 'property',
  contract_id        BIGINT NOT NULL,               -- supplier = 0002 contracts(id)
  apartment_id       BIGINT NOT NULL,               -- IS ABOUT (apartment); denormalised from contract for lookup
  condition_rating   SMALLINT,
  accuracy_rating    SMALLINT,
  cleanliness_rating SMALLINT,
  noise_rating       SMALLINT,

  -- Foreign Keys forces the disjointness of the two subtypes
  CONSTRAINT fk_property_reviews_reviews
    FOREIGN KEY (review_id, review_kind)
    REFERENCES reviews (review_id, review_kind) ON DELETE CASCADE,            -- child dies with its parent
  CONSTRAINT fk_property_reviews_contract
  FOREIGN KEY (contract_id) REFERENCES contracts (id) ON DELETE CASCADE,   -- a reviewed stay is evidence, never deleted
  CONSTRAINT fk_property_reviews_apartment
    FOREIGN KEY (apartment_id) REFERENCES apartments (id) ON DELETE CASCADE,  -- RESTRICT, not CASCADE: deleting the apartment must not orphan the parent review row

  -- Uniques
  CONSTRAINT uq_property_reviews_contract
    UNIQUE (contract_id),                           -- one property review per contract

  -- Checks
  CONSTRAINT chk_property_reviews_kind
    CHECK (review_kind = 'property'),               -- pins this row to its own discriminator
  CONSTRAINT chk_property_reviews_condition
    CHECK (condition_rating   BETWEEN 1 AND 5),
  CONSTRAINT chk_property_reviews_accuracy
    CHECK (accuracy_rating    BETWEEN 1 AND 5),
  CONSTRAINT chk_property_reviews_cleanliness
    CHECK (cleanliness_rating BETWEEN 1 AND 5),
  CONSTRAINT chk_property_reviews_noise
    CHECK (noise_rating       BETWEEN 1 AND 5)
);

CREATE INDEX idx_property_reviews_apartment
  ON property_reviews (apartment_id);

-- =========================================================
-- 5. PERSON REVIEW (subtype)
-- =========================================================
-- One review per person per stay. Eligibility comes from stays, not from a direct contract link.

CREATE TABLE person_reviews (
  review_id             BIGINT PRIMARY KEY,
  review_kind           review_type NOT NULL DEFAULT 'person',
  stay_id               BIGINT NOT NULL,            -- shared-tenancy proof
  reviewed_user_id      BIGINT NOT NULL,            -- IS ABOUT (person)
  communication_rating  SMALLINT,
  respect_rating        SMALLINT,
  cleanliness_rating    SMALLINT,
  rules_adherence_rating SMALLINT,

  -- Foreign Keys
  CONSTRAINT fk_person_reviews_reviews
    FOREIGN KEY (review_id, review_kind)
    REFERENCES reviews (review_id, review_kind) ON DELETE CASCADE,
  CONSTRAINT fk_person_reviews_stay
    FOREIGN KEY (stay_id) REFERENCES stays (stay_id) ON DELETE CASCADE, -- if stay is deleted then the reveiw shouldnt be there too
  CONSTRAINT fk_person_reviews_target
    FOREIGN KEY (reviewed_user_id) REFERENCES users (user_id) ON DELETE CASCADE,  -- the review is useless if there is no user
  -- Uniques
  CONSTRAINT uq_person_reviews_stay_target
    UNIQUE (stay_id, reviewed_user_id),             -- one review per person per stay

  -- Checks
  CONSTRAINT chk_person_reviews_kind
    CHECK (review_kind = 'person'),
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
