# Data dictionary

Status: v1.0 (User entity) — discussion and hardening closed; DDL draft written
for review at `docs/database/ddl/0001-user-entity.sql`. Remaining `[GATE]` items
must be pinned before that SQL reaches a real database. Parked items are
explicit ("revisit when needed").

## Global conventions (settled)

- Every table carries `created_at` and `updated_at` (`timestamptz`, NOT NULL;
  `created_at DEFAULT now()`; `updated_at` maintained on every update — trigger
  vs application-managed is a pre-implementation gate item).
- Derived attributes are computed at read time and are not stored
  (documented exceptions: `birthday` under U-NID, `rating_value` under U-RATING).
- Surrogate primary keys are `BIGINT GENERATED ALWAYS AS IDENTITY`; every FK
  column referencing them is `BIGINT` too (`U-FK`).
- Internal ids are never exposed in public URLs or public API payloads; public
  references use handles (`username`).
- Soft delete is dropped (`U-LIFE`): deletion is physical and walks ownership
  chains; lifecycle `status` carries operational states only.

## users

Owning module: Identity (`accounts/`; credential column governed jointly with
`authentication/`).

| Field | Meaning | PostgreSQL type | Nullability | Constraints | Owning module |
| --- | --- | --- | --- | --- | --- |
| id | Surrogate internal identifier | BIGINT GENERATED ALWAYS AS IDENTITY | NOT NULL | PRIMARY KEY | Identity/accounts |
| username | Public handle; used in URLs; optional login identifier | text | NOT NULL | UNIQUE; charset/length/reserved-word rules are a pre-implementation gate; rename policy parked (U-HANDLE) | Identity/accounts |
| email | Primary login identifier and contact address | text | NOT NULL | UNIQUE; lower()-index vs CITEXT normalization is a pre-implementation gate | Identity/accounts |
| password_hash | The single credential (hash output only) | text | NOT NULL | Never plaintext | Identity/authentication |
| full_name | Legal identity, whole string, contracts show it (§12.3) — single column (B5) | text | NOT NULL | naming/length limits are a pre-implementation gate | Identity/accounts |
| national_id | Government-issued ID (Egypt: 14 digits; encodes birth date). Required for every user (U-NID2 boundary). Source of truth for `birthday` | char(14) | NOT NULL | UNIQUE; digits app-validated (U-VALID); PII — read access restricted, masked in API responses | Identity/accounts |
| birthday | Date of birth — materialized from `national_id` digits (century digit + YYMMDD) at signup; never user-entered; write-protected; app-enforced, no DB cross-check (B6) | date | NOT NULL | | Identity/accounts |
| gender | Registration gender used by shared-housing filters (U-GEN) | char(1) | NOT NULL | CHECK (gender IN ('M','F')) — value-set invariant kept in DB pending U-VALID confirm | Identity/accounts |
| phone_number | Contact channel for staff coordination | char(11) | NULL | UNIQUE when present (partial index); format app-validated (U-VALID) | Identity/accounts |
| status | Account lifecycle: `active`, `suspended` (hard delete has no status — deletion is physical) | text | NOT NULL | DEFAULT 'active'; CHECK(enum); transitions: admin flips active↔suspended; user self-delete = physical delete (B1/B7) | Identity/accounts |
| email_verified | Email verification state (B4) | boolean | NOT NULL | DEFAULT false | Identity/accounts |
| last_login_at | Most recent successful login | timestamptz | NULL | maintained by authentication; not indexed unless a query needs it | Identity/authentication |
| created_at | Row creation timestamp | timestamptz | NOT NULL | DEFAULT now() | (global) |
| updated_at | Last update timestamp | timestamptz | NOT NULL | maintained on every update | (global) |

## profiles

Owning module: Identity (`profiles/`).

| Field | Meaning | PostgreSQL type | Nullability | Constraints | Owning module |
| --- | --- | --- | --- | --- | --- |
| user_id | The account whose profile this presents | BIGINT | NOT NULL | PRIMARY KEY; FK -> users.id ON DELETE CASCADE (owned row dies with owner) | Identity/profiles |
| display_name | Public display name | text | NOT NULL | | Identity/profiles |
| about | Short introduction (idea doc §17) | text | NULL | length limit is a pre-implementation gate | Identity/profiles |
| location | Display location, free text — provisional; structured location and D13 distance semantics land in the Properties/Discovery round | text | NULL | visibility governed by is_public; staff/admin see it regardless | Identity/profiles |
| is_public | Profile visibility flag — default visible (B7); opt-out platform | boolean | NOT NULL | DEFAULT true; staff/admin bypass (operational roles, permissions.md) | Identity/profiles |
| profile_picture_url | Avatar reference — object-storage URL/path; image bytes never in PostgreSQL | text | NULL | | Identity/profiles |
| open_to_housemates | Explicit opt-in to appear in housemate discovery (§8, D10) — default not matchable (B7) | boolean | NOT NULL | DEFAULT false | Identity/profiles |
| languages_spoken | Languages the user can live with (U-LANG, team-added) | text | NULL | [GATE] value model: free text vs enum list vs child rows | Identity/profiles |
| preferences | Living preferences (idea doc §8 areas) stored as JSONB; keys are fixed constants provided by the application, the user picks values for them; required at signup | jsonb | NOT NULL | DEFAULT '{}'::jsonb; [GATE] key/value contract documented + application validation tests; the DB cannot enforce anything inside JSONB | Identity/profiles |
| additional_info | Free-form context beyond the structured areas | text | NULL | length limit is a pre-implementation gate | Identity/profiles |
| workplace | Optional workplace context (idea doc §17) | text | NULL | [GATE] parked: include in first release? | Identity/profiles |
| rating_value | Cached aggregate of published people-reviews of this user | numeric(3,2) | NULL when no published reviews (NULL = "not yet rated"; never written as 0) | maintained by a database trigger; trigger events: review created, score edited, review deleted, publish state changed (D09) | Identity/profiles |
| created_at | Row creation timestamp | timestamptz | NOT NULL | DEFAULT now() | (global) |
| updated_at | Last update timestamp | timestamptz | NOT NULL | maintained on every update | (global) |

Per-field visibility flags: parked (D10); profile-level `is_public` only for now.

## students

Owning module: Identity (`profiles/`).

| Field | Meaning | PostgreSQL type | Nullability | Constraints | Owning module |
| --- | --- | --- | --- | --- | --- |
| user_id | The account holding student status | BIGINT | NOT NULL | PRIMARY KEY; FK -> users.id ON DELETE CASCADE (1:1) | Identity/profiles |
| student_id | Platform-minted identifier serving student-facing screens (reversal recorded) | uuid | NOT NULL | UNIQUE; DEFAULT uuidv7() | Identity/profiles |
| university_id | Attended university | BIGINT | NOT NULL | FK -> universities.id | Identity/profiles |
| status | Student-status verification: `unverified`, `verified` | text | NOT NULL | DEFAULT 'unverified'; CHECK(enum); flippers: automated dummy pass + admins; verified_by holds admin override only | Identity/profiles |
| university_email | University-claim email; required | text | NOT NULL | UNIQUE; verification is course-scope dummy (no domain checks — U-VERIFY2) | Identity/profiles |
| study_year | Current study year (idea doc §7.2 proposed refinement) | smallint | NULL | [GATE] range CHECK | Identity/profiles |
| verified_at | When verification completed | timestamptz | NULL | set by the verification actor | Identity/profiles |
| verified_by | Admin who verified by override (self-FK into users); automated verifications leave NULL | BIGINT | NULL | FK -> users.id ON DELETE SET NULL | Identity/profiles |
| created_at | Row creation timestamp | timestamptz | NOT NULL | DEFAULT now() | (global) |
| updated_at | Last update timestamp | timestamptz | NOT NULL | maintained on every update | (global) |

Faculty: cut (U-FAC — no confirmed requirement; recoverable in additional_info).
Campus modeling: deferred (U-CAMP — Properties/Discovery round; §7.1).

## universities

Owning module: Identity (provisional — U-UNI2; Discovery reads via public
contract; rows provisioned by admin/seed).

| Field | Meaning | PostgreSQL type | Nullability | Constraints | Owning module |
| --- | --- | --- | --- | --- | --- |
| id | Surrogate identifier | BIGINT GENERATED ALWAYS AS IDENTITY | NOT NULL | PRIMARY KEY | Identity |
| name | Official university name | text | NOT NULL | UNIQUE | Identity |
| short_name | Common abbreviation (e.g. "CU") | text | NULL | UNIQUE when present | Identity |
| location | Campus reference — provisional free text; structure lands with D13 in Properties/Discovery round | text | NULL | | Identity |
| created_at | Row creation timestamp | timestamptz | NOT NULL | DEFAULT now() | (global) |
| updated_at | Last update timestamp | timestamptz | NOT NULL | maintained on every update | (global) |

## Deletion policy (User entity, settled)

- Deleting a user is a **physical delete**; owned rows cascade (`profiles`,
  `students` rows die with their owner).
- Reviews **by** a deleted user: cascade (`B2`).
- Reviews **about** a deleted user: survive with the target FK `SET NULL`;
  display contract: NULL target renders as "User deleted" (`B3`/`U-GHOST`).
  This FK is explicitly exempt from the "owned rows cascade" rule — it is a
  referencing-participant relation, not an ownership relation.

## Decision log — User entity

| ID | Decision | Status | Notes |
| --- | --- | --- | --- |
| U-PK | Surrogate BIGINT identity PK; internal ids never public; `username` absorbs public URLs | Settled | PG 18 offers native `uuidv7()` as the documented alternative, rejected same round |
| U-PK-EVAL | Snowflake-style IDs evaluated and rejected | Settled | They serve distributed generation needs; Nuzulna has one PostgreSQL coordinator, one app node, internal ids |
| U-FK | FK columns use the referenced key's type (BIGINT) | Settled | Standing rule |
| U-AGE | Derived attributes computed on read | Settled | Exceptions: birthday (U-NID), rating_value (U-RATING) |
| U-TIME | Timestamps on every table | Settled | Trigger-vs-app maintenance of updated_at is a global gate |
| U-CRED | Single password credential stored in `users` | Deferred | Reopen when the authentication strategy is researched |
| U-LOGIN | Login by email or username + password; email and username both UNIQUE | Settled | |
| U-VERIFY | `email_verified boolean NOT NULL DEFAULT false` | Settled | B4 |
| U-NAMES | Legal name = single `full_name` in `users`; display name in `profiles` | Settled | B5 — Arabic names don't split; contracts carry the whole string |
| U-GEN | `gender` on `users`, account-level truth; values `Male`/`Female` via `gender_type` enum | Settled | Value set is the user's own edit (full words, replacing earlier M/F); native enum replaces the CHECK (U-VALID amendment) |
| U-LANG | `languages_spoken` accepted as team-added requirement | Accepted | [GATE] value model |
| U-PREF | Preferences as JSONB; fixed key constants in the application layer, user supplies values; customer-facing only | Settled (reversal) | Supersedes the typed-columns decision; enforcement moved to the application — key set + validation tests are gate items; the DB cannot guard JSONB keys |
| U-RATING | Stored `rating_value`, trigger-maintained over published reviews only | Settled | NULL = not yet rated; never 0 |
| U-UNI | `universities` entity; `students.university_id` FK — no free-text university | Settled | Typo-variant search failure (§8) ruled text out |
| U-UNI2 | Universities owned by Identity; Discovery reads via public contract | Provisional | Revisit in Discovery round |
| U-FAC | Faculty: not a structured column | Settled | Recoverable in additional_info |
| U-CAMP | Campus reference modeling | Deferred | Properties/Discovery round (§7.1) |
| U-STU | Student verification by university email; dummy passing (course scope, no domain/roster validation); flippers: automated pass + admin override; `verified_at`/`verified_by` audit; staff-mediated flip removed | Settled (reversal of B7's staff-flip) | Upgrade path recorded: `email_domains` column on universities + tests, when real verification matters |
| U-EXTID | `student_id`: platform-minted uuidv7, NOT NULL, UNIQUE — "ours" | Settled (reversal) | Honest note recorded: the stated consumer (editing one's university profile) is functionally user_id + the students row; kept as accepted redundancy for course scope; composite pair-unique dropped — a globally minted uuid needs only its own uniqueness |
| U-NID | NID required for all (U-NID2); single source of truth; `birthday` materialized at signup, app-enforced, no DB cross-check | Settled | B6 — write-protected, never user-edited |
| U-NID2 | Course-scope boundary: every user holds a 14-digit national ID; NID-less/foreign-user modeling out of scope | Settled | Deliberate simplification, recorded |
| U-VIS | Profile-level visibility; `is_public DEFAULT true`; staff/admin bypass | Settled | Opt-out platform |
| U-OPTIN | `open_to_housemates DEFAULT false` | Settled | Being matchable is opt-in (D10) |
| U-LIFE | Hard delete; `status` = `active`/`suspended`; physical delete walks ownership chains; no `deleted_at` | Settled | Reversal of earlier soft-delete draft, recorded B1 |
| U-GHOST | Reviews about a deleted user survive; target FK `SET NULL`; display "User deleted" | Settled | B3 override — protects reviewer-authored content |
| U-VERIFY2 | Verification is a course-scope dummy: any university_email passes; no domain list or roster checks enforced | Settled | Upgrade path recorded: `email_domains` column on universities (or app constants) + validation tests — future work |
| U-VALID | Layering rule: DB enforces structure only (FK, UNIQUE, NOT NULL); format/pattern/length validation lives in the application layer | Settled (user directive) | No pattern CHECKs in the DB. Type note (reversal recorded): char(n) was flipped to text, then RESTORED at user's directive — §8.3 facts stand (no storage/perf difference; shorter-than-length values get space-padded, mitigated by app validation). `registration_no varchar(20)` kept as user's own choice (length cap). Tier map FINAL per user confirm: structure + value sets = DB; formats = app. Implementation amendment: value sets moved from CHECK constraints to native ENUM types (gender_type, account_status, student_status, owner_type, staff_status) per user directive — enum stored as 4-byte int; ADD VALUE possible, removal not supported |
| U-HANDLE | Username rename policy / URL permanence | Parked | Revisit when routing design exists |
| U-D10 | Audience matrix beyond "customers see, landlords don't"; per-field visibility | Parked | |
| U-WORK | `workplace` include in first release | Parked | |

## Pre-implementation gate tracker (Phase 3 — pending, from User entity)

- JSONB preferences: exact key set + allowed values documented; application-layer validation tests named (the DB enforces nothing inside JSONB).
- `languages_spoken` value model.
- Format/length/pattern rules (username charset, email normalization, phone, national_id digits, languages model) — enforced and tested in the APPLICATION layer (U-VALID); the DB holds no pattern checks for them.
- `rating_value` trigger implementation + tests (incl. "delete last review → NULL").
- `study_year` range CHECK.
- `updated_at` maintenance mechanism (trigger vs application).
- Only the gate-tracker items above remain for the User entity.
