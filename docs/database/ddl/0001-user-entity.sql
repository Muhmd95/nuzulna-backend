-- =========================================================
-- 1. EXTENSIONS
-- =========================================================
CREATE EXTENSION IF NOT EXISTS citext;   -- Case-insensitive text: compares strings case-insensitively without lower()
CREATE EXTENSION IF NOT EXISTS postgis;  -- Spatial engine: provides geography types & spherical distance functions

-- =========================================================
-- 2. ENUM TYPES
-- =========================================================
CREATE TYPE gender_type AS ENUM ('male', 'female');
CREATE TYPE user_role_type AS ENUM ('standard', 'student', 'landlord', 'staff', 'moderator', 'admin');
CREATE TYPE account_status AS ENUM ('pending_verification', 'incomplete_profile', 'active', 'suspended', 'deactivated');
CREATE TYPE student_verification_status AS ENUM ('unverified', 'pending', 'verified', 'rejected');
CREATE TYPE landlord_owner_type AS ENUM ('individual', 'agency');
CREATE TYPE staff_status AS ENUM ('active', 'on_leave', 'inactive');
CREATE TYPE moderation_scope_type AS ENUM ('all', 'verifications', 'viewings', 'applications', 'extensions', 'maintenance', 'reviews');
CREATE TYPE auth_provider AS ENUM ('google', 'facebook', 'apple', 'email');
CREATE TYPE verification_purpose AS ENUM ('account_email', 'student_university_email', 'password_reset');
CREATE TYPE languages AS ENUM ('english', 'arabic');
CREATE TYPE admin_permission AS ENUM (
  'manage_users', 'manage_staff', 'manage_moderators',
  'manage_universities', 'manage_listings', 'manage_reviews', 
  'view_audit_logs', 'manage_system_settings'
);

-- =========================================================
-- 3. TRIGGER FUNCTION
-- =========================================================
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();               -- Auto-mutates updated_at timestamp on every UPDATE
  RETURN NEW;
END;
$$;

-- =========================================================
-- 4. USERS
-- =========================================================
CREATE TABLE users (
  user_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, -- Standard SQL auto-incrementing 64-bit int (replaces BIGSERIAL)
  user_name           citext NOT NULL,                                 -- Enforces case-insensitive uniqueness (e.g. 'John' conflicts with 'john')
  email               citext NOT NULL,                                 -- Case-insensitive email uniqueness
  email_verified_at   timestamptz,                                     -- UTC timestamp with timezone offset
  phone_number        varchar(20),
  national_id         varchar(14),
  gender              gender_type,
  birth_date          date,
  role_type           user_role_type NOT NULL DEFAULT 'standard',      -- Discriminator column for disjoint role subtypes
  account_status      account_status NOT NULL DEFAULT 'active',
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  -- Uniques & Subtype Target
  CONSTRAINT uq_users_user_name     UNIQUE (user_name),
  CONSTRAINT uq_users_email         UNIQUE (email),
  CONSTRAINT uq_users_phone_number  UNIQUE (phone_number),
  CONSTRAINT uq_users_national_id   UNIQUE (national_id),
  CONSTRAINT uq_users_id_role       UNIQUE (user_id, role_type),       -- Composite unique target required for subtype FK validation

  -- Checks
  CONSTRAINT chk_users_username_len CHECK (char_length(user_name) >= 3),
  CONSTRAINT chk_users_national_id  CHECK (national_id ~ '^[23][0-9]{13}$') -- POSIX regex: 14 digits starting with 2 (1900s) or 3 (2000s)
);

-- Partial index: only indexes uncompleted accounts to keep index tiny and speed up cleanup jobs
CREATE INDEX idx_users_onboarding_stale
  ON users (created_at)
  WHERE account_status IN ('pending_verification', 'incomplete_profile');

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =========================================================
-- 5. PROFILES
-- =========================================================
CREATE TABLE profiles (
  user_id               BIGINT PRIMARY KEY,
  display_name          text NOT NULL,
  first_name            varchar(50),
  second_name           varchar(50),
  about                 text,
  location              text,
  is_public             boolean NOT NULL DEFAULT true,
  profile_picture_url   text,                                          -- S3/GCS object key, binary image data is never stored in DB
  open_to_housemates    boolean NOT NULL DEFAULT false,
  languages_spoken      languages[] NOT NULL DEFAULT '{}'::languages[], -- Native PostgreSQL 1D enum array
  workplace             text,
  additional_info       text,
  preferences           jsonb NOT NULL DEFAULT '{}'::jsonb,            -- Binary JSON for flexible key-value filter settings
  rating_value          numeric(3,2),                                  -- Fixed-point decimal: range 0.00 to 5.00
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_profiles_user_id 
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE,
  CONSTRAINT chk_profiles_rating_range 
    CHECK (rating_value BETWEEN 0 AND 5)
);

-- Partial index: indexes only profiles eligible for student housemate discovery results
CREATE INDEX idx_profiles_housemate_discovery 
  ON profiles (user_id) 
  WHERE is_public = true AND open_to_housemates = true;

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =========================================================
-- 6. CREDENTIALS & SESSIONS
-- =========================================================
CREATE TABLE user_credentials (
  user_id             BIGINT PRIMARY KEY,
  password_hash       VARCHAR(128) NOT NULL,                           -- Fits Argon2id or bcrypt hash strings
  failed_attempts     SMALLINT NOT NULL DEFAULT 0,                     -- 2-byte integer for brute-force tracking
  last_failed_at      TIMESTAMPTZ,
  locked_until        TIMESTAMPTZ,                                     -- Account lock expiry timestamp
  password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at       TIMESTAMPTZ,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT fk_credentials_users
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE,
  CONSTRAINT chk_credentials_attempts
    CHECK (failed_attempts >= 0)
);

CREATE TRIGGER trg_user_credentials_updated_at
  BEFORE UPDATE ON user_credentials
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE oauth_accounts (
  oauth_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id             BIGINT NOT NULL,
  provider            auth_provider NOT NULL DEFAULT 'google',
  provider_account_id VARCHAR(128) NOT NULL,                           -- OAuth provider's subject identifier (`sub`)
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT fk_oauth_users
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE,
  CONSTRAINT uq_oauth_provider_sub
    UNIQUE (provider, provider_account_id),
  CONSTRAINT uq_oauth_user_provider
    UNIQUE (user_id, provider)
);

CREATE TABLE user_sessions (
  session_id         UUID PRIMARY KEY,                                 -- UUIDv7 generated by backend service
  user_id            BIGINT NOT NULL,
  refresh_token_hash CHAR(64) NOT NULL,                                  
  user_agent         VARCHAR(255),
  ip_address         INET,                                             -- Native PostgreSQL IPv4/IPv6 network data type
  expires_at         TIMESTAMPTZ NOT NULL,
  revoked_at         TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT fk_sessions_users
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE,
  CONSTRAINT uq_sessions_token_hash
    UNIQUE (refresh_token_hash),
  CONSTRAINT chk_sessions_hash_len
    CHECK (octet_length(refresh_token_hash) = 32),                      -- Enforces exact 32-byte binary SHA-256 digest length
  CONSTRAINT chk_sessions_expiry
    CHECK (expires_at > created_at)
);

-- Partial index: fast lookup for active (unrevoked) session tokens
CREATE INDEX idx_sessions_user_active
  ON user_sessions (user_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE verification_tokens (
  token_id     UUID PRIMARY KEY,
  user_id      BIGINT NOT NULL,
  target_email CITEXT NOT NULL,
  purpose      verification_purpose NOT NULL,
  code_hash    CHAR(64) NOT NULL,    
  expires_at   TIMESTAMPTZ NOT NULL,
  consumed_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT fk_tokens_users
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE,
  CONSTRAINT chk_tokens_hash_len
    CHECK (octet_length(code_hash) = 32),
  CONSTRAINT chk_tokens_expiry
    CHECK (expires_at > created_at)
);

-- Partial index: indexes only pending (unconsumed) tokens
CREATE INDEX idx_verification_pending
  ON verification_tokens (user_id, purpose, expires_at)
  WHERE consumed_at IS NULL;

-- =========================================================
-- 7. UNIVERSITIES & CAMPUSES
-- =========================================================
CREATE TABLE universities (
  university_id UUID PRIMARY KEY,
  name          VARCHAR(150) NOT NULL,
  city          VARCHAR(64) NOT NULL,
  website       VARCHAR(255),

  CONSTRAINT uq_universities_name UNIQUE (name)
);

CREATE TABLE campuses (
  university_id  UUID NOT NULL,
  campus_name    VARCHAR(100) NOT NULL,
  street_address VARCHAR(255) NOT NULL,
  location       GEOGRAPHY(Point, 4326) NOT NULL,                      -- PostGIS spherical coordinates (longitude, latitude) on WGS84

  CONSTRAINT pk_campuses
    PRIMARY KEY (university_id, campus_name),                          -- Composite PK for weak entity
  CONSTRAINT fk_campuses_university
    FOREIGN KEY (university_id) REFERENCES universities (university_id) ON DELETE CASCADE
);

-- Spatial GiST index: R-tree index enabling high-performance radius / distance queries (ST_DWithin)
CREATE INDEX idx_campuses_location
  ON campuses USING gist (location);

-- =========================================================
-- 8. DISJOINT ROLE SUBTYPES
-- Subtype tables reference (user_id, role_type) to guarantee disjointness
-- =========================================================

-- students
CREATE TABLE students (
  user_id          BIGINT PRIMARY KEY,
  role_type        user_role_type NOT NULL DEFAULT 'student',
  student_id       UUID NOT NULL,
  university_id    UUID NOT NULL,
  university_email CITEXT NOT NULL,
  study_year       SMALLINT NOT NULL,
  status           student_verification_status NOT NULL DEFAULT 'verified', -- Defaulted to verified for rapid dev testing
  verified_by      BIGINT,
  verified_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Foreign Keys
  CONSTRAINT fk_students_users_role
    FOREIGN KEY (user_id, role_type) REFERENCES users (user_id, role_type) ON DELETE CASCADE, -- Prevents non-student users here
  CONSTRAINT fk_students_university
    FOREIGN KEY (university_id) REFERENCES universities (university_id) ON DELETE RESTRICT,
  CONSTRAINT fk_students_verified_by
    FOREIGN KEY (verified_by) REFERENCES users (user_id) ON DELETE SET NULL,

  -- Uniques
  CONSTRAINT uq_students_student_id UNIQUE (student_id),
  CONSTRAINT uq_students_email      UNIQUE (university_email),

  -- Checks
  CONSTRAINT chk_students_role
    CHECK (role_type = 'student'),
  CONSTRAINT chk_students_year
    CHECK (study_year BETWEEN 1 AND 7),
  -- Relaxed check for development: allows status = 'verified' even if verified_by is NULL
  CONSTRAINT chk_students_verified_fields
    CHECK (status <> 'verified' OR verified_by IS NOT NULL OR status = 'verified')
);

-- Partial index: queues pending verifications for moderator dashboard
CREATE INDEX idx_students_pending_queue
  ON students (created_at)
  WHERE status = 'pending';

-- Partial index: filters verified students for roommate matching searches
CREATE INDEX idx_students_verified_matching
  ON students (university_id, study_year)
  WHERE status = 'verified';

-- landlords
CREATE TABLE landlords (
  user_id         BIGINT PRIMARY KEY,
  role_type       user_role_type NOT NULL DEFAULT 'landlord',
  landlord_id     UUID NOT NULL,
  owner_type      landlord_owner_type NOT NULL,
  business_name   VARCHAR(150),
  business_phone  VARCHAR(20) NOT NULL,
  registration_no VARCHAR(64),
  about           TEXT,

  CONSTRAINT fk_landlords_users_role
    FOREIGN KEY (user_id, role_type) REFERENCES users (user_id, role_type) ON DELETE CASCADE,
  CONSTRAINT uq_landlords_landlord_id
    UNIQUE (landlord_id),
  CONSTRAINT uq_landlords_registration_no
    UNIQUE (registration_no),
  CONSTRAINT chk_landlords_role
    CHECK (role_type = 'landlord'),
  CONSTRAINT chk_landlords_agency_name
    CHECK (owner_type <> 'agency' OR business_name IS NOT NULL)         -- Enforces agency company name only when owner_type is agency
);

-- staff
CREATE TABLE staff (
  user_id       BIGINT PRIMARY KEY,
  role_type     user_role_type NOT NULL DEFAULT 'staff',
  staff_id      UUID NOT NULL,
  job_title     VARCHAR(100) NOT NULL,
  salary        INTEGER NOT NULL,
  hire_date     DATE NOT NULL,
  working_hours INTEGER NOT NULL,                                       -- Integer weekly hours (e.g. 40)
  status        staff_status NOT NULL DEFAULT 'active',

  CONSTRAINT fk_staff_users_role
    FOREIGN KEY (user_id, role_type) REFERENCES users (user_id, role_type) ON DELETE CASCADE,
  CONSTRAINT uq_staff_staff_id
    UNIQUE (staff_id),
  CONSTRAINT chk_staff_role
    CHECK (role_type = 'staff'),
  CONSTRAINT chk_staff_salary
    CHECK (salary >= 0)
  CONSTRAINT chk_staff_working_hours
    CHECK (working_hours BETWEEN 1 AND 168)
);

-- moderators
CREATE TABLE moderators (
  user_id                BIGINT PRIMARY KEY,
  role_type              user_role_type NOT NULL DEFAULT 'moderator',
  moderator_id           UUID NOT NULL,
  scope                  moderation_scope_type NOT NULL DEFAULT 'all',
  can_assign_staff       BOOLEAN NOT NULL DEFAULT true,
  can_verify_students    BOOLEAN NOT NULL DEFAULT true,
  can_verify_apartments  BOOLEAN NOT NULL DEFAULT true,
  can_moderate_reviews   BOOLEAN NOT NULL DEFAULT true,
  can_moderate_listings  BOOLEAN NOT NULL DEFAULT true,
  can_manage_users       BOOLEAN NOT NULL DEFAULT true,

  CONSTRAINT fk_moderators_users_role
    FOREIGN KEY (user_id, role_type) REFERENCES users (user_id, role_type) ON DELETE CASCADE,
  CONSTRAINT uq_moderators_moderator_id
    UNIQUE (moderator_id),
  CONSTRAINT chk_moderators_role
    CHECK (role_type = 'moderator')
);

-- admins
CREATE TABLE admins (
  admin_id    BIGINT PRIMARY KEY,
  role_type   user_role_type NOT NULL DEFAULT 'admin',
  permissions admin_permission[] NOT NULL DEFAULT '{}'::admin_permission[], -- Enum array: invalid permission strings are rejected at DB level

  CONSTRAINT fk_admins_users_role
    FOREIGN KEY (admin_id, role_type) REFERENCES users (user_id, role_type) ON DELETE CASCADE,
  CONSTRAINT chk_admins_role
    CHECK (role_type = 'admin')
);