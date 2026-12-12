-- Discovery: housing-wanted posts, accommodation proposals, and public profile keyset index.

-- =========================================================
-- 1. ENUM TYPES
-- =========================================================

CREATE TYPE housing_post_status AS ENUM (
  'open',
  'fulfilled',
  'expired'
);

CREATE TYPE proposal_status AS ENUM (
  'submitted',
  'withdrawn'
);

-- =========================================================
-- 2. HOUSING WANTED POSTS
-- =========================================================

CREATE TABLE housing_wanted_posts (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  author_user_id      BIGINT NOT NULL,
  title               VARCHAR(200) NOT NULL,
  city                VARCHAR(100) NOT NULL,
  neighborhood        VARCHAR(100),
  desired_rental_mode rental_mode NOT NULL,
  budget_min          NUMERIC(10, 2),
  budget_max          NUMERIC(10, 2) NOT NULL,
  desired_start       timestamptz NOT NULL,
  desired_end         timestamptz,
  body                TEXT,
  status              housing_post_status NOT NULL DEFAULT 'open',
  expires_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_housing_wanted_posts_user
    FOREIGN KEY (author_user_id) REFERENCES users (user_id) ON DELETE CASCADE,

  CONSTRAINT chk_housing_wanted_posts_budget
    CHECK (
      (budget_min IS NULL OR budget_min >= 0)
      AND budget_max >= 0
      AND (budget_min IS NULL OR budget_min <= budget_max)
    ),

  CONSTRAINT chk_housing_wanted_posts_dates
    CHECK (desired_end IS NULL OR desired_start < desired_end)
);

CREATE TRIGGER trg_housing_wanted_posts_updated_at
  BEFORE UPDATE ON housing_wanted_posts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX idx_housing_wanted_posts_open_feed
  ON housing_wanted_posts (created_at DESC, id DESC)
  WHERE status = 'open';

CREATE INDEX idx_housing_wanted_posts_author
  ON housing_wanted_posts (author_user_id, created_at DESC, id DESC);

CREATE INDEX idx_housing_wanted_posts_city_mode
  ON housing_wanted_posts (city, desired_rental_mode)
  WHERE status = 'open';

-- =========================================================
-- 3. ACCOMMODATION PROPOSALS
-- =========================================================

CREATE TABLE accommodation_proposals (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  post_id       BIGINT NOT NULL,
  landlord_id   BIGINT NOT NULL,
  listing_id    BIGINT NOT NULL,
  proposed_rent NUMERIC(10, 2) NOT NULL,
  message       TEXT,
  status        proposal_status NOT NULL DEFAULT 'submitted',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_accommodation_proposals_post
    FOREIGN KEY (post_id) REFERENCES housing_wanted_posts (id) ON DELETE CASCADE,
  CONSTRAINT fk_accommodation_proposals_landlord
    FOREIGN KEY (landlord_id) REFERENCES landlords (landlord_id) ON DELETE CASCADE,
  CONSTRAINT fk_accommodation_proposals_listing
    FOREIGN KEY (listing_id) REFERENCES listings (id) ON DELETE CASCADE,

  CONSTRAINT chk_accommodation_proposals_rent
    CHECK (proposed_rent >= 0)
);

CREATE TRIGGER trg_accommodation_proposals_updated_at
  BEFORE UPDATE ON accommodation_proposals
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE UNIQUE INDEX uq_accommodation_proposals_active_post_listing
  ON accommodation_proposals (post_id, listing_id)
  WHERE status <> 'withdrawn';

CREATE INDEX idx_accommodation_proposals_post_created
  ON accommodation_proposals (post_id, created_at DESC, id DESC);

CREATE INDEX idx_accommodation_proposals_landlord_created
  ON accommodation_proposals (landlord_id, created_at DESC, id DESC);

-- =========================================================
-- 4. PUBLIC PROFILES KEYSET INDEX (MATCHING)
-- =========================================================

CREATE INDEX idx_profiles_public_keyset
  ON profiles (created_at DESC, user_id DESC)
  WHERE is_public = true;
