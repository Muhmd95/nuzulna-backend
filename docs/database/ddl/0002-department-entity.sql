-- Property-family DDL — draft v1 (apartments / photos / amenities / listings / rooms / verifications /
-- calendar entries / viewings / contracts / apartment reviews)
-- Everything in this file is under-review draft material for the Properties / Viewings / Rentals /
-- Reviews rounds — a field is settled only once its decision is recorded in
-- docs/database/data-dictionary.md (only the User family is recorded so far).
-- The user family (users, profiles, students, universities, landlords, staff, admins) is designed in
-- 0001-user-entity.sql and is NOT redefined here: cross-family rows reference users / landlords /
-- staff from that file. Conventions match 0001: BIGINT identity PKs; BIGINT FKs; internal ids never
-- public; timestamps everywhere; physical delete (owned rows cascade); format/pattern/length
-- validation lives in the APPLICATION layer (U-VALID) — no pattern CHECKs here.
-- Apply after 0001-user-entity.sql.

-- Value-set enums (user directive: native ENUMs replace CHECK constraints — same rule as 0001).
-- Stored as 4-byte ints; adding a value: ALTER TYPE ... ADD VALUE; removing: not supported —
-- treat these sets as fixed vocabulary. A column may share the enum type's name (owner_type precedent).
CREATE TYPE rental_mode         AS ENUM ('whole','rooms');
CREATE TYPE listing_status      AS ENUM ('draft','submitted','under_verification','changes_required','published','paused','archived'); -- §6 suggested states
CREATE TYPE gender_restriction  AS ENUM ('males_only','females_only');  -- [REVIEW] no value for "no restriction" yet
CREATE TYPE payment_frequency   AS ENUM ('monthly','quarterly','annually');
CREATE TYPE noise_policy        AS ENUM ('quiet','moderate','flexible');
CREATE TYPE room_type           AS ENUM ('private','shared');
CREATE TYPE calendar_entry_type AS ENUM ('confirmed_rental','active_stay','approved_extension','pending_application','temporary_hold','viewing_appointment','maintenance_block'); -- §13
CREATE TYPE viewing_status      AS ENUM ('requested','being_arranged','scheduled','completed','cancelled','no_show'); -- §11
CREATE TYPE contract_status     AS ENUM ('draft','awaiting_confirmation','confirmed','active','completed','cancelled','ended_early'); -- §12.3

CREATE TABLE apartments (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,  -- apartment_id; consumers = photo/room/listing/calendar rows (apartment_id)
  landlord_id          BIGINT NOT NULL REFERENCES landlords(id),         -- supplier = 0001 landlords (0001 names apartments.landlord_id as its consumer); [GATE] on-delete policy — ownership chain (U-LIFE) suggests CASCADE
  governorate          text NOT NULL,                                    -- [GATE] free text vs structured location (§7.1 search fields)
  city                 text NOT NULL,
  neighborhood         text NOT NULL,
  street_address       text NOT NULL,
  latitude             numeric NOT NULL,                                 -- [GATE] precision; point column vs pair (D13 proximity)
  longitude            numeric NOT NULL,
  floor_number         int NOT NULL,
  building_floor_count int NOT NULL,
  has_elevator         boolean NOT NULL DEFAULT false,
  total_area_m2        numeric NOT NULL,                                 -- [GATE] precision
  bedroom_count        int NOT NULL,
  bathroom_count       int NOT NULL,
  apartment_type       text NOT NULL,                                    -- kept from the earlier draft; [GATE] value set vs enum (like room_type)
  is_verified          boolean NOT NULL DEFAULT false,                   -- [REVIEW] flag vs reading the verifications rows
  rating               numeric(3,2),                                     -- trigger-maintained from published apartment reviews; NULL = not yet rated, never 0 (U-RATING precedent; scale 3,2 assumed pending review)
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE apartment_photos (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  apartment_id  BIGINT NOT NULL REFERENCES apartments(id) ON DELETE CASCADE,  -- owned row dies with its apartment
  photo_url     text NOT NULL,                        -- object-storage path; bytes never here (profile_picture_url precedent)
  display_order int NOT NULL DEFAULT 0,               -- was "order" (a reserved word) in the earlier draft
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE amenities (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE apartment_amenities (
  apartment_id BIGINT NOT NULL REFERENCES apartments(id) ON DELETE CASCADE,
  amenity_id   BIGINT NOT NULL REFERENCES amenities(id),  -- shared reference data: no cascade; [GATE] delete policy
  PRIMARY KEY (apartment_id, amenity_id)
);

CREATE TABLE listings (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  apartment_id        BIGINT NOT NULL REFERENCES apartments(id) ON DELETE CASCADE,
  rental_mode         rental_mode NOT NULL,             -- whole vs rooms (§5.1); switching/advertising both = D02
  title               text NOT NULL,
  description         text NOT NULL,
  rent                numeric(10,2) NOT NULL,           -- [GATE] money precision/currency policy (global dictionary note)
  deposit             numeric(10,2) NOT NULL,           -- [GATE] money precision/currency policy
  included_utilities  text,
  extra_charges       text,
  minimum_stay_days   int NOT NULL,
  maximum_stay_days   int,
  payment_frequency   payment_frequency NOT NULL,
  smoking_allowed     boolean NOT NULL DEFAULT false,   -- property rule — distinct from residents' preferences (§5.2)
  pets_allowed        boolean NOT NULL DEFAULT false,
  visitors_allowed    boolean NOT NULL DEFAULT false,
  gender_restriction  gender_restriction NOT NULL,
  noise_policy        noise_policy NOT NULL,
  other_rules         text,
  available_count     int NOT NULL,                     -- capacity semantics per rental_mode; [GATE] D02/D03
  listing_status      listing_status NOT NULL DEFAULT 'draft',  -- column shares the enum name (owner_type precedent); §6 publication states
  published_at        timestamptz,
  paused_at           timestamptz,
  archived_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE listing_photos (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id         BIGINT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  apartment_photo_id BIGINT NOT NULL REFERENCES apartment_photos(id) ON DELETE CASCADE,  -- reuses apartment-owned photos; removing the source photo removes it from the listing; [REVIEW]
  display_order      int NOT NULL DEFAULT 0,
  UNIQUE (listing_id, apartment_photo_id)  -- the earlier draft declared BOTH id and the pair as PRIMARY KEY (invalid SQL); the pair is a UNIQUE here
);

CREATE TABLE verifications (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  apartment_id BIGINT NOT NULL REFERENCES apartments(id) ON DELETE CASCADE,
  staff_id     BIGINT NOT NULL REFERENCES staff(id),   -- attribution; staff row dies with its user (0001); [GATE] NOT NULL vs SET NULL (students.verified_by precedent)
  verified_at  timestamptz NOT NULL,
  scope        text NOT NULL,                          -- what was checked (§6: a label states scope + date)
  outcome      text NOT NULL,
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rooms (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  apartment_id BIGINT NOT NULL REFERENCES apartments(id) ON DELETE CASCADE,
  room_number  text NOT NULL,                         -- [REVIEW] uniqueness within the apartment?
  type         room_type NOT NULL,                    -- private vs shared
  capacity     int NOT NULL DEFAULT 1,                -- shared-room places live here (D03)
  area_m2      numeric,
  rent         numeric(10,2) NOT NULL,               -- per-room rent; [GATE] money policy
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE room_photos (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id       BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  photo_url     text NOT NULL,
  display_order int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE calendar_entries (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  apartment_id       BIGINT NOT NULL REFERENCES apartments(id) ON DELETE CASCADE,
  room_id            BIGINT REFERENCES rooms(id) ON DELETE CASCADE,  -- NULL = whole-apartment scope; [GATE] scope rules per entry type (§13)
  start_date         date NOT NULL,                  -- [GATE] date boundaries, turnaround gaps, hold expiry (§13 open decisions)
  end_date           date NOT NULL,
  type               calendar_entry_type NOT NULL,   -- authoritative state, not a visual (§13)
  occupant_count     int NOT NULL DEFAULT 0,
  available_capacity int NOT NULL,
  note               text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE viewings (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id   BIGINT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  user_id      BIGINT NOT NULL REFERENCES users(id),   -- supplier = 0001 users
  staff_id     BIGINT REFERENCES staff(id),            -- NULL until assigned; a viewing does not reserve the accommodation (§11)
  scheduled_at timestamptz,
  status       viewing_status NOT NULL DEFAULT 'requested',  -- §11 states; rescheduling keeps history
  outcome      text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE contracts (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id      BIGINT NOT NULL REFERENCES listings(id),  -- no ON DELETE: agreed terms must outlive later listing edits (§12.3); [GATE] retention rule
  landlord_id     BIGINT NOT NULL REFERENCES landlords(id), -- supplier = 0001 landlords
  user_id         BIGINT NOT NULL REFERENCES users(id),     -- supplier = 0001 users
  room_id         BIGINT REFERENCES rooms(id) ON DELETE CASCADE,  -- NULL = whole-apartment contract; [REVIEW] room deletion vs contract history
  rent_amount     numeric(10,2) NOT NULL,         -- snapshot of the agreed price
  start_date      date NOT NULL,                  -- planned dates; actual dates are separate columns
  end_date        date NOT NULL,
  actual_end_date date,                           -- early departure / completion record (§12.3)
  status          contract_status NOT NULL DEFAULT 'draft',  -- §12.3 states; column shares the enum name
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX one_active_contract_per_user_per_listing
  ON contracts (listing_id, user_id)
  WHERE status IN ('confirmed', 'active');      -- at most one confirmed/active contract per user per listing

CREATE UNIQUE INDEX one_active_contract_per_user_per_room
  ON contracts (room_id, user_id)
  WHERE status IN ('confirmed', 'active') AND room_id IS NOT NULL;   -- room-level contracts only; NULL room_id = whole-apartment contract

CREATE TABLE apartment_reviews (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contract_id  BIGINT NOT NULL UNIQUE REFERENCES contracts(id),  -- one review per contract; eligibility = recorded stay (§15.2)
  user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- reviewer's reviews leave with them (B2 / U-GHOST, recorded in 0001)
  apartment_id BIGINT NOT NULL REFERENCES apartments(id),
  rating       int NOT NULL,                          -- [GATE] range (1..5?) app-layer per U-VALID
  comment      text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Cross-family deletion policy — deliberately left open here (compare 0001's "Ghost-review policy"
-- note, which records future FK choices without applying them). Rows referencing users / landlords /
-- staff from 0001 keep the default ON DELETE NO ACTION until the Viewings / Rentals / Reviews rounds
-- decide attribution vs cascade, so nothing is silently invented. With this draft a user deletion
-- fails while such rows exist — the safe default, never silent data loss:
--   viewings.user_id, viewings.staff_id, contracts.user_id, contracts.landlord_id, contracts.listing_id,
--   verifications.staff_id (NOT NULL + no policy), apartment_reviews.apartment_id, apartment_reviews.contract_id
-- Reviews ABOUT people later follow 0001's recorded pattern: reviewer link CASCADE (B2), target link SET NULL.
