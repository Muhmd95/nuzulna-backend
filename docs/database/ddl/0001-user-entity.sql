-- User family DDL — draft v4 (User entity + role extensions: landlords / staff / admins)
-- User-entity tables settled in the v3 review; the three role-extension tables are NEW
-- in this draft and await review. Every decision: docs/database/data-dictionary.md.
-- Conventions: BIGINT identity PKs; BIGINT FKs; internal ids never public; timestamps everywhere;
-- physical delete (owned rows cascade); platform-minted ids live only where they are ours;
-- format/pattern/length validation lives in the APPLICATION layer (U-VALID) — no pattern CHECKs here.

-- Value-set enums (user directive: native ENUMs replace CHECK constraints).
-- Stored as 4-byte ints; adding a value: ALTER TYPE ... ADD VALUE; removing: not supported —
-- treat these sets as fixed vocabulary.
CREATE TYPE gender_type     AS ENUM ('male','female');
CREATE TYPE account_status  AS ENUM ('active','suspended');
CREATE TYPE student_status  AS ENUM ('unverified','verified');
CREATE TYPE owner_type      AS ENUM ('individual','company');  -- type and column share a name: legal in PG
CREATE TYPE staff_status    AS ENUM ('active','on_leave','terminated');

CREATE TABLE universities (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL UNIQUE,             -- official name
  short_name  text UNIQUE,                      -- abbreviation, e.g. "CU"
  location    text,                             -- free text until Properties/Discovery settles structure
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username       text NOT NULL UNIQUE,          -- public handle; URLs use it
  email          text NOT NULL UNIQUE,          -- login identifier; [GATE] lower()/CITEXT
  password_hash  text NOT NULL,                 -- hash output only
  full_name      text NOT NULL,                 -- legal name; contracts show it
  national_id    char(14) NOT NULL UNIQUE,      -- 14 digits; PII: restricted reads
  birthday       date NOT NULL,                 -- materialized from national_id digits at signup; app-enforced
  gender         gender_type NOT NULL,          -- Male/Female, your value set materialized as the enum
  phone_number   char(11),                      -- Egyptian mobile, app-validated (U-VALID)
  status         account_status NOT NULL DEFAULT 'active',
  email_verified boolean NOT NULL DEFAULT false,
  last_login_at  timestamptz,                   -- maintained by authentication
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_phone_number_present
  ON users (phone_number)
  WHERE phone_number IS NOT NULL;               -- unique only when present

CREATE TABLE profiles (
  user_id             BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name        text NOT NULL,
  about               text,                     -- short introduction
  location            text,                     -- free text until D13 settles
  is_public           boolean NOT NULL DEFAULT true,
  profile_picture_url text,                     -- object-storage path; bytes never here
  open_to_housemates  boolean NOT NULL DEFAULT false,
  languages_spoken    text,                     -- [GATE] value model
  workplace           text,
  additional_info     text,                     -- free text beyond structured preferences
  preferences         jsonb NOT NULL DEFAULT '{}'::jsonb, -- keys are app-layer constants; user fills values; [GATE] contract
  rating_value        numeric(3,2),             -- trigger-maintained from published people-reviews; NULL = not yet rated
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE students (
  user_id          BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  student_id       uuid NOT NULL UNIQUE DEFAULT uuidv7(), -- platform-minted, "ours" (U-EXTID)
  university_id    BIGINT NOT NULL REFERENCES universities(id),
  university_email text NOT NULL UNIQUE,         -- required at claim; [DUMMY VERIFICATION]
  status           student_status NOT NULL DEFAULT 'unverified',
  study_year       smallint,                     -- [GATE] range check
  verified_at      timestamptz,
  verified_by      BIGINT REFERENCES users(id) ON DELETE SET NULL, -- admin override only; automated pass leaves NULL
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- Ghost-review policy (future reviews table, recorded so it is never re-decided silently):
--   reviewer_user_id ... ON DELETE CASCADE   -- author's reviews leave with them (B2)
--   target_user_id   ... ON DELETE SET NULL  -- kept reviews display "User deleted" (B3/U-GHOST)

-- ---------------------------------------------------------------------------
-- Role extensions (landlord / staff / admin) — NEW in this draft, under review
-- Shared shape per your direction: id (the role id) + user_id (the account link).
-- Any user may hold any combination of role rows — §5.3's open "role combinations"
-- question is answered structurally; restricting combinations is app-layer policy.
-- Provisioning: the first admin comes from seed data; staff accounts are created by
-- admins — neither role has a signup path.

CREATE TABLE landlords (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, -- landlord_id; consumer = apartments.landlord_id — owns apartments with it
  user_id         BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE, -- account holding the role
  owner_type      owner_type NOT NULL DEFAULT 'individual', -- [REVIEW] individual vs agency
  business_name   text,          -- agency/company display name; [GATE] required when owner_type = 'company' (app rule)
  registration_no varchar(20),          -- commercial registry number; [GATE] format
  business_phone  char(11),      -- [REVIEW] keep or cut (Q2)
  about           text,          -- short commercial description, shown on the public landlord page
  -- trimmed from the RentCast owner schema: mailing address, tax_id, website — add back only if a screen reads them
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE staff (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, -- staff_id; consumer = assignment/verification rows (§6 assignment, §19.2 workload) — later rounds
  user_id           BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  job_title         text,        -- e.g. verifier / mediator / support; [GATE] value set vs free text
  hire_date         date NOT NULL DEFAULT CURRENT_DATE, -- starting date
  employment_status staff_status NOT NULL DEFAULT 'active', -- [REVIEW] value set
  salary            numeric(10,2), -- [GATE] money policy (currency); PII — masked in API responses, admin-only reads
  work_hours        int,           -- working hours; [GATE] meaning per day
  -- staff authorization comes from assignment rows, not permission lists — that is how §5.3's
  -- "how do staff permissions differ from admin permissions" resolves: two different mechanisms.
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admins (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, -- admin_id; consumer = audit/attribution rows — none exist yet
  user_id     BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb, -- keys are app-layer constants; true = granted, false/absent = denied; [GATE] key list
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- Permission keys seeded from the admin scope in the idea doc §5.3:
--   users.manage, listings.manage, staff.manage, config.manage (+ future keys, app constants).
-- Full RBAC pivot (roles + permissions + join tables) is the recorded upgrade path — not built for course scope.
