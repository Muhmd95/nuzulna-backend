-- Properties family: apartments, photos, rooms, amenities, verifications, listings.
-- Depends on 0001-identity.sql (landlords). Apply after 0001.
-- apartment_verifications.assignment_id gets its FK at the end of 0003.

-- =========================================================
-- 1. ENUM TYPES
-- =========================================================

-- whole = exclusive lease of the entire apartment; rooms = one listing per private
-- room inside a shared apartment.
CREATE TYPE rental_mode AS ENUM ('whole', 'rooms');

-- Publicly addressable states only. The pre-publication workflow from §2.3
-- (draft -> submitted -> under_verification -> changes_required) is NOT modelled
-- here; listings enter the system in a publishable state and the moderator gate
-- (B06) is enforced by the application before insert.
-- [REVIEW] If B06 later needs the pre-publication states, add them with
-- ALTER TYPE ... ADD VALUE ... BEFORE 'published'; existing values cannot be
-- reordered. Treat this list as fixed vocabulary until then.
CREATE TYPE listing_status AS ENUM ('published', 'paused', 'archived');

CREATE TYPE payment_frequency AS ENUM ('monthly', 'quarterly', 'annually');

CREATE TYPE verification_result AS ENUM ('passed', 'changes_required', 'failed');

-- =========================================================
-- 2. APARTMENTS
-- =========================================================

CREATE TABLE apartments (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,   -- apartment_id in the ERD
  landlord_id     UUID NOT NULL,                                   -- OWNS: supplier = 0001 landlords(landlord_id) public id

  -- Composite address, flattened
  neighborhood    VARCHAR(100) NOT NULL,                             -- Address.Neighborhood
  city            VARCHAR(100) NOT NULL,                             -- Address.City
  street_address  VARCHAR(255) NOT NULL,                             -- Address.Street_Address
  latitude        NUMERIC(10,8) NOT NULL,                            -- Address.Latitude
  longitude       NUMERIC(11,8) NOT NULL,                            -- Address.Longitude

  floor_number    INT NOT NULL,
  total_area_m2   NUMERIC(8,2) NOT NULL,
  bedroom_count   INT NOT NULL DEFAULT 0,
  bathroom_count  INT NOT NULL DEFAULT 1,
  furnished       BOOLEAN NOT NULL DEFAULT true,
  rating          NUMERIC(3,2),                                      -- intended to be trigger-maintained from property_reviews (0004); [GATE] no such trigger exists yet; NULL = not yet rated, never 0

  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_apartments_landlord
    FOREIGN KEY (landlord_id) REFERENCES landlords (landlord_id) ON DELETE CASCADE,   -- deleting the landlord deletes their properties

  -- Checks
  CONSTRAINT chk_apartments_coordinates
    CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180),
  CONSTRAINT chk_apartments_area
    CHECK (total_area_m2 > 0),
  CONSTRAINT chk_apartments_bedrooms
    CHECK (bedroom_count >= 0),
  CONSTRAINT chk_apartments_bathrooms
    CHECK (bathroom_count >= 0),
  CONSTRAINT chk_apartments_rating
    CHECK (rating BETWEEN 0 AND 5)
);

CREATE INDEX idx_apartments_landlord
  ON apartments (landlord_id);


CREATE TRIGGER trg_apartments_updated_at
  BEFORE UPDATE ON apartments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();   -- defined in 0001

-- =========================================================
-- 3. APARTMENT PHOTOS
-- =========================================================
-- Multivalued composite photos attribute of APARTMENT.

CREATE TABLE apartment_photos (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  apartment_id  BIGINT NOT NULL,
  photo_url     text NOT NULL,                        -- object-storage key; bytes never here (profile_picture_url precedent)
  caption       VARCHAR(255),
  display_order INT NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_apartment_photos_apartment
    FOREIGN KEY (apartment_id) REFERENCES apartments (id) ON DELETE CASCADE,   -- owned row dies with its apartment

  -- Checks
  CONSTRAINT chk_apartment_photos_order
    CHECK (display_order >= 0)
);

-- Referencing side of the apartment FK.
CREATE INDEX idx_apartment_photos_apartment
  ON apartment_photos (apartment_id);

CREATE TRIGGER trg_apartment_photos_updated_at
  BEFORE UPDATE ON apartment_photos
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =========================================================
-- 4. ROOMS
-- =========================================================
-- ROOM: weak entity of APARTMENT identified by (apartment_id, room_number).
-- The composite PK is the ERD's weak-entity design; it also means every consumer
-- must reference the pair, which is what keeps a listing from pointing at a room
-- that belongs to a different apartment (B05).
-- capacity is pinned to 1: private bedrooms only, no shared occupancy.

CREATE TABLE rooms (
  apartment_id          BIGINT NOT NULL,
  room_number           INT NOT NULL,                 -- Room_Number: partial key within the apartment

  capacity              INT NOT NULL DEFAULT 1,
  rent                  NUMERIC(10,2) NOT NULL,
  area_m2               NUMERIC(8,2),
  has_private_bathroom  BOOLEAN NOT NULL DEFAULT false,
  furnished             BOOLEAN NOT NULL DEFAULT true,
  description           text,

  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),

  -- Primary Key (weak entity)
  CONSTRAINT pk_rooms
    PRIMARY KEY (apartment_id, room_number),

  -- Foreign Keys
  CONSTRAINT fk_rooms_apartment
    FOREIGN KEY (apartment_id) REFERENCES apartments (id) ON DELETE CASCADE,   -- HAS: room cannot outlive its apartment

  -- Checks
  CONSTRAINT chk_rooms_number
    CHECK (room_number > 0),
  CONSTRAINT chk_rooms_capacity
    CHECK (capacity = 1),
  CONSTRAINT chk_rooms_rent
    CHECK (rent >= 0),
  CONSTRAINT chk_rooms_area
    CHECK (area_m2 > 0)
);

CREATE TRIGGER trg_rooms_updated_at
  BEFORE UPDATE ON rooms
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =========================================================
-- 5. AMENITIES
-- =========================================================
-- AMENITY: shared catalog of physical features. Reference data, not owned rows.

CREATE TABLE amenities (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,   -- amenity_id in the ERD
  name        VARCHAR(100) NOT NULL,
  category    VARCHAR(50),                                       -- e.g. appliances, safety, comfort
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  -- Uniques
  CONSTRAINT uq_amenities_name
    UNIQUE (name)
);

CREATE TRIGGER trg_amenities_updated_at
  BEFORE UPDATE ON amenities
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- PROVIDES: M:N between APARTMENT and AMENITY, with quantity as a relationship
-- attribute. Pure link table — no timestamps.

CREATE TABLE apartment_amenities (
  apartment_id BIGINT NOT NULL,
  amenity_id   BIGINT NOT NULL,
  quantity     INT NOT NULL DEFAULT 1,

  -- Primary Key
  CONSTRAINT pk_apartment_amenities
    PRIMARY KEY (apartment_id, amenity_id),

  -- Foreign Keys
  CONSTRAINT fk_apartment_amenities_apartment
    FOREIGN KEY (apartment_id) REFERENCES apartments (id) ON DELETE CASCADE,
  CONSTRAINT fk_apartment_amenities_amenity
    FOREIGN KEY (amenity_id) REFERENCES amenities (id) ON DELETE RESTRICT,   -- shared reference data: never cascaded away

  -- Checks
  CONSTRAINT chk_apartment_amenities_quantity
    CHECK (quantity >= 1)
);

-- Reverse lookup: "apartments that have amenity X".
CREATE INDEX idx_apartment_amenities_amenity
  ON apartment_amenities (amenity_id);


-- =========================================================
-- 6. APARTMENT VERIFICATIONS
-- =========================================================
CREATE TABLE apartment_verifications (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,   -- verification_id in the ERD
  apartment_id      BIGINT NOT NULL,
  assignment_id     BIGINT,                                            -- 0003 work order; NULL = not yet dispatched

  verification_date timestamptz,                                       -- NULL until the inspection is performed
  result            verification_result,
  findings          text,                                              -- staff observations

  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_apartment_verifications_apartment
    FOREIGN KEY (apartment_id) REFERENCES apartments (id) ON DELETE CASCADE,

  -- Uniques
  CONSTRAINT uq_apartment_verifications_assignment
    UNIQUE (assignment_id),                     -- one work item per work order; NULLs do not collide

  -- Checks
  CONSTRAINT chk_apartment_verifications_result
    CHECK (result IS NULL OR verification_date IS NOT NULL)   -- a result implies the inspection happened
);

CREATE INDEX idx_apartment_verifications_apartment
  ON apartment_verifications (apartment_id);

CREATE TRIGGER trg_apartment_verifications_updated_at
  BEFORE UPDATE ON apartment_verifications
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =========================================================
-- 7. LISTINGS
-- =========================================================

CREATE TABLE listings (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,   -- listing_id in the ERD
  apartment_id      BIGINT NOT NULL,
  room_number       INT,                                               -- was room_id in the ERD; NULL = whole apartment

  title             VARCHAR(200) NOT NULL,
  rental_mode       rental_mode NOT NULL,
  description       text NOT NULL,

  rent              NUMERIC(10,2) NOT NULL,
  deposit           NUMERIC(10,2) NOT NULL,
  payment_frequency payment_frequency NOT NULL DEFAULT 'monthly',      -- was payment_freq in the ERD
  rules             text,                                              -- house rules: smoking, guests, quiet hours

  listing_status    listing_status NOT NULL DEFAULT 'published',       -- column shares the enum name (owner_type precedent)
  published_at      timestamptz DEFAULT now(),
  paused_at         timestamptz,

  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_listings_apartment
    FOREIGN KEY (apartment_id) REFERENCES apartments (id) ON DELETE CASCADE,
  CONSTRAINT fk_listings_room
    FOREIGN KEY (apartment_id, room_number)
    REFERENCES rooms (apartment_id, room_number) ON DELETE CASCADE,

  -- Checks
  CONSTRAINT chk_listings_rent
    CHECK (rent >= 0),
  CONSTRAINT chk_listings_deposit
    CHECK (deposit >= 0),
  CONSTRAINT chk_listings_room_mode
    CHECK (
      (rental_mode = 'whole' AND room_number IS NULL)
      OR (rental_mode = 'rooms' AND room_number IS NOT NULL)
    )
);


CREATE INDEX idx_listings_room
  ON listings (apartment_id, room_number);

CREATE TRIGGER trg_listings_updated_at
  BEFORE UPDATE ON listings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

