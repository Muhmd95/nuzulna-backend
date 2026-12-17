# Nuzulna — Identity API Reference *(Historical Design Spec)*

> [!WARNING]
> **For Frontend Integration, use the live guides and OpenAPI contract instead of this design document:**
> - **Auth, Sessions & Profiles:** [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md)
> - **Admin Portal (`/admin/*`):** [Frontend_Admin_Guide.md](Frontend_Admin_Guide.md)
> - **Authoritative Contract:** [openapi.yml](../openapi.yml)
>
> **Differences from this original design spec on `trunk`:**
> - **Registration & Verification:** `POST /auth/register` and `POST /auth/register/landlord` require `national_id` at registration; verification uses `POST /auth/verify-email` (`{ email, otp }`), `POST /auth/resend-otp`, `POST /auth/reset-password` (`{ token, new_password }`), and `POST /auth/change-password` (`{ current_password, new_password }`).
> - **Profiles:** Live routes are `/me/profile`, `/me/profile/picture`, `/me/profile/housemate`, `/users/:userId/profile`, and `/me/landlord`.
> - **Admin:** `moderators.scope` and `can_verify_students` were removed; `staff` includes `staff_type` (`field` | `office`); `GET /admin/staff` is `admin`-only; `PATCH /admin/users/:userId` edits `user_name`, `email`, and `national_id` (not `phone_number`).
> - **Not Implemented Yet:** `GET /users/check`, `PATCH /auth/email`, Google OAuth (`/auth/oauth/google`, `/me/oauth/*`), `GET/DELETE /me`, `/users` CRUD, `PATCH /users/:userId/national-id`, and `POST/GET/PATCH /users/:userId/landlord`.

## Base URL

```
/api/v1
```

## Auth Header

All endpoints outside `/auth/*` and explicitly public ones require:

```
Authorization: Bearer <access_token>
```

## Standard Status Codes

| Code | Meaning |
| --- | --- |
| 200 | OK |
| 201 | Created |
| 204 | No Content |
| 400 | Bad Request (validation failure) |
| 401 | Unauthorized (missing / expired token) |
| 403 | Forbidden (insufficient role) |
| 404 | Not Found |
| 409 | Conflict (duplicate email, username, etc.) |
| 410 | Gone (token already consumed) |
| 422 | Unprocessable Entity (constraint violation) |
| 429 | Too Many Requests (rate-limited) |

---

## Module Structure

All endpoints in this document belong to the **Identity** module and are handled by its internal sub-modules:

```
Identity Module
├── internal/auth    ← Auth flows, sessions, passwords, tokens, JwtAuthGuard & RolesGuard
└── internal/users   ← Profiles, housemates, landlord profile lookup

Admin Module (top-level: src/modules/admin)
└── internal/management ← Super-admin user moderation, staff, moderator & admin management (/admin/*)
```

---

## Authentication Flow Overview

```mermaid
flowchart TD
    Start([User arrives]) --> Choice{Registration<br/>method?}

    %% ── Email/password registration ──
    Choice -->|Email / Password| REG["POST /auth/register<br/>status = pending_verification"]
    REG --> OTP_SENT["OTP sent to email"]
    OTP_SENT --> VERIFY["POST /auth/verify-email<br/>status → incomplete_profile"]
    VERIFY --> PROFILE["PUT /users/:id/profile<br/>status → active"]
    PROFILE --> ACTIVE([Account Active])

    %% ── Google OAuth ──
    Choice -->|Google| OAUTH["POST /auth/oauth/google"]
    OAUTH --> NEW_OR_EXISTING{New user?}
    NEW_OR_EXISTING -->|Yes| OAUTH_NEW["Create user + profile stub<br/>status = incomplete_profile"]
    OAUTH_NEW --> PROFILE
    NEW_OR_EXISTING -->|No| TOKENS_ISSUED["Return access + refresh tokens"]
    TOKENS_ISSUED --> ACTIVE

    %% ── Normal login ──
    ACTIVE --> LOGIN["POST /auth/login<br/>→ access + refresh tokens"]
    LOGIN --> SESSION["user_sessions row created"]
    SESSION --> USING([Using the app])

    %% ── Token lifecycle ──
    USING -->|Token expires| REFRESH["POST /auth/refresh<br/>Rotate refresh token"]
    REFRESH --> USING
    USING -->|Done| LOGOUT["POST /auth/logout<br/>Revoke session"]

    %% ── Password recovery ──
    ACTIVE -->|Forgot password| FORGOT["POST /auth/forgot-password<br/>OTP to email"]
    FORGOT --> RESET["POST /auth/reset-password<br/>Consume token, new hash"]
    RESET --> LOGIN

    %% ── Authenticated changes ──
    USING -->|Change password| CHG_PWD["PATCH /auth/password<br/>Revokes other sessions"]
    USING -->|Change email| CHG_EMAIL["PATCH /auth/email<br/>status → pending_verification"]
    CHG_EMAIL --> OTP_SENT
    USING -->|Link Google| LINK_OAUTH["POST /me/oauth/google<br/>Add provider to account"]
    USING -->|Unlink Google| UNLINK_OAUTH["DELETE /users/:id/oauth/google<br/>Blocked if last method"]

    %% ── Admin actions ──
    ACTIVE -->|Admin suspends| SUSPEND["PATCH /admin/users/:id/status<br/>status → suspended"]
    SUSPEND -->|Admin reactivates| ACTIVE
    SUSPEND -->|Admin deletes| HARD_DEL["DELETE /users/:id<br/>Physical delete — row removed"]
    USING -->|Self delete| SELF_DEL["DELETE /me<br/>Physical delete — row removed"]
    HARD_DEL --> GONE([User row deleted])
    SELF_DEL --> GONE

    %% ── Account lockout ──
    LOGIN -->|5 failed attempts| LOCKED["Account locked<br/>locked_until set"]
    LOCKED -->|Wait for expiry| LOGIN
    LOCKED -->|Admin clears| ADMIN_UNLOCK["DELETE /admin/users/:id/lockout<br/>Reset failed_attempts"]
    ADMIN_UNLOCK --> LOGIN
```

---

## Identity Flow Diagrams

The endpoint groups below must be executed in order — each state is produced by the previous endpoint. The authentication lifecycle (register → verify → login → refresh → logout) is diagrammed above; these cover the remaining ordered flows.

> **Schema alignment (`0007` & `0010`):**
> - The `students` table was dropped in migration `0010`; `universities` and `campuses` remain as reference directory tables.
> - `users.account_status` defaults to `'pending_verification'`, and transitioning to `'active'` requires `national_id IS NOT NULL` (`chk_users_active_requires_national_id`).
> - `admins.permissions` was dropped in migration `0010` (admins act by role).
> - Role subtype disjointness (`landlords`, `staff`, `moderators`, `admins`) is enforced by `BEFORE INSERT` triggers (`enforce_subtype_disjointness()`).

### Staff & moderator provisioning

Only admins can provision operational roles. Staff and moderator creation are end-to-end: a `users` row and the subtype row are created in one call.

```mermaid
flowchart TD
    Admin([Admin]) --> KIND{Who is being provisioned?}
    KIND -->|Staff member| STAFF["POST /staff<br/>creates users + staff row<br/>email, job_title, salary, hire_date, working_hours"]
    KIND -->|Moderator| MOD["POST /moderators<br/>creates users + moderators row<br/>email, scope, can_* flags"]
    STAFF --> S_LIST["GET /staff · GET /staff/:staffId<br/>salary visible to admin/moderator only"]
    S_LIST --> S_MANAGE["PATCH /staff/:staffId<br/>job_title, salary, working_hours, status"]
    S_MANAGE -->|"status = inactive"| OFF_S([Staff inactive])
    S_MANAGE --> S_MANAGE
    MOD --> M_LIST["GET /moderators · GET /moderators/:moderatorId"]
    M_LIST --> M_MANAGE["PATCH /moderators/:moderatorId<br/>scope, any can_* flag"]
    M_MANAGE --> M_MANAGE
    M_MANAGE -->|"DELETE /moderators/:moderatorId"| OFF_M([Moderator removed])
    STAFF -.->|"wrong role? PATCH /admin/users/:userId/role<br/>drops old subtype row first"| PROMO([role_type changed])
    MOD -.-> PROMO
```

### Account deletion & deactivation

Physical hard deletion (`DELETE /me`, `DELETE /users/:userId`) removes the `users` row and cascades owned rows (`profiles`, `profile_languages`, credentials, sessions, tokens, role subtypes). However, `contracts.rental_application_id` uses `ON DELETE RESTRICT`, which blocks hard-deleting any user who has rental contracts (or reviews tied to those contracts). Those accounts transition to `account_status = 'deactivated'` (or `'suspended'`).

```mermaid
flowchart TD
    USER([Authenticated user]) --> CHECK{Has contracts?}
    CHECK -->|No| HARD["DELETE /me or DELETE /users/:userId<br/>physical delete — users row removed"]
    HARD --> CASCADE["Ownership cascade:<br/>profiles, profile_languages, credentials, sessions, tokens removed"]
    CASCADE --> FREED(["Account gone — email + username available again"])
    CHECK -->|Yes| DEACT["PATCH /admin/users/:userId/status<br/>status = deactivated (preserves contract/review history)"]
    USER -.->|"temporary block"| SUSPEND["PATCH /admin/users/:userId/status<br/>status = suspended — reversible"]
```

---

# 1 · `identity/internal/auth`

> **Owns:** `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`, and authorization guards/decorators

## 1.1 Registration & Login

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/auth/register` | Public | Create user (`role_type=standard`, `account_status=pending_verification`). Insert `users` + `user_credentials` + `verification_tokens`. Fire OTP email | `users`, `user_credentials`, `verification_tokens` |
| `POST` | `/auth/login` | Public | Verify password hash, return `{accessToken, refreshToken}`, create `user_sessions` row. Increment `failed_attempts` on failure; set `locked_until` after threshold | `user_credentials`, `user_sessions` |
| `POST` | `/auth/logout` | Bearer | Set `user_sessions.revoked_at = now()` for the calling session | `user_sessions` |
| `POST` | `/auth/refresh` | Refresh token | Rotate refresh token. Lookup by SHA-256 hash via `idx_sessions_user_active` | `user_sessions` |

## 1.2 Email Verification

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/auth/verify-email` | Public | Body: `{user_id, otp}`. Hash OTP, match `verification_tokens` (`purpose=account_email`, `consumed_at IS NULL`). Stamp `consumed_at`, set `email_verified_at`, advance `account_status → incomplete_profile` | `verification_tokens`, `users` |
| `POST` | `/auth/resend-verification` | Public | New `verification_tokens` row (old expires naturally). Rate-limited. Only when `account_status=pending_verification` | `verification_tokens` |

> **Why `target_email` matters:** if a user changes their email before verifying, the old token's `target_email` won't match `users.email` and silently fails — they get a fresh OTP for the new address.

## 1.3 Password Management

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/auth/forgot-password` | Public | Issue `verification_tokens` (`purpose=password_reset`). Send OTP to registered email | `verification_tokens` |
| `POST` | `/auth/reset-password` | Public | Body: `{token_id, otp, new_password}`. Consume token, update `password_hash`, reset `failed_attempts=0`, clear `locked_until`, stamp `password_changed_at` | `verification_tokens`, `user_credentials` |
| `PATCH` | `/auth/password` | Bearer | Body: `{current_password, new_password}`. Verify current hash; update `user_credentials`; revoke all other sessions | `user_credentials`, `user_sessions` |

## 1.4 Email Change (authenticated)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `PATCH` | `/auth/email` | Bearer | Body: `{new_email, password}`. Update `users.email`, clear `email_verified_at`, reset `account_status → pending_verification`, issue new OTP | `users`, `verification_tokens` |

> Re-enters the email verification flow entirely — account is locked until new email is confirmed.

## 1.5 OAuth

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/auth/oauth/google` | Public | Upsert `oauth_accounts`. New user: create `users` + profile stub (`account_status=incomplete_profile`). Existing: return tokens | `oauth_accounts`, `users`, `profiles`, `user_sessions` |

## 1.6 Session Management

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/me/sessions` | Bearer | Own active sessions (`revoked_at IS NULL`). Returns `user_agent`, `ip_address`, `expires_at` | `user_sessions` |
| `DELETE` | `/me/sessions/:sessionId` | Bearer | Revoke one of own sessions | `user_sessions` |
| `DELETE` | `/me/sessions` | Bearer | Revoke all own sessions (full logout everywhere) | `user_sessions` |
| `GET` | `/users/:userId/sessions` | Bearer (owner/admin) | Active sessions. Uses `idx_sessions_user_active` | `user_sessions` |
| `DELETE` | `/users/:userId/sessions/:sessionId` | Bearer (owner/admin) | Revoke one session | `user_sessions` |
| `DELETE` | `/users/:userId/sessions` | Bearer (admin) | Revoke all sessions for a user | `user_sessions` |

## 1.7 OAuth Connections

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/me/oauth` | Bearer | List own linked providers | `oauth_accounts` |
| `POST` | `/me/oauth/google` | Bearer | Link Google to existing account. Body: `{id_token}`. Insert `oauth_accounts` row. 409 if already linked | `oauth_accounts` |
| `DELETE` | `/me/oauth/:provider` | Bearer | Unlink provider. **Blocked if no `user_credentials` row** — user would have no login method | `oauth_accounts`, `user_credentials` (check) |
| `GET` | `/users/:userId/oauth` | Bearer (owner/admin) | List linked providers (`uq_oauth_user_provider`) | `oauth_accounts` |
| `DELETE` | `/users/:userId/oauth/:provider` | Bearer (owner/admin) | Unlink provider. Same safety check | `oauth_accounts`, `user_credentials` (check) |

## 1.8 Authorization Infrastructure (Guards & Decorators)

No HTTP endpoints. Provides:

- **JWT Strategy** — validates access tokens, extracts `user_id` + `role_type`
- **Role Guard** — `@Roles('admin', 'moderator')` decorator enforcement
- **Ownership Guard** — ensures `:userId` param matches caller or caller is admin
- **Permission Guard** — checks `moderators.can_*` flags (`admins` has full administrative authority via role)
- **Account Status Guard** — blocks `suspended` and `deactivated` accounts from operations

---

# 2 · `identity/internal/users`

> **Owns:** `users` (core record), `profiles`, `profile_languages` (`0010`), and `landlords`

## 2.1 Self Shortcuts (`/me`)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/me` | Bearer | Own user record (no credentials/hashes) | `users` |
| `DELETE` | `/me` | Bearer | Self-delete: physical delete when no `contracts` exist (owned rows cascade); otherwise set `account_status = 'deactivated'` | `users` + owned rows |

## 2.2 User CRUD (Admin / Staff)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/users` | Bearer (staff/admin) | Paginated list. Filter: `role_type`, `account_status`, `created_at` range. Keyset on `(created_at, user_id)` — no OFFSET | `users` |
| `GET` | `/users/:userId` | Bearer (owner/admin) | Full record. `national_id` gated to owner + admin | `users` |
| `PATCH` | `/users/:userId` | Bearer (owner/admin) | Update `email`, `phone_number`, `user_name`. **Never `national_id` here** | `users` |
| `DELETE` | `/users/:userId` | Bearer (admin) | Physical delete if no `contracts` exist (cascading `profiles`, `profile_languages`, credentials, sessions, tokens); blocked by `contracts` (`ON DELETE RESTRICT`) — use `deactivated` instead | `users` + owned rows |

## 2.3 National ID (dedicated flow)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `PATCH` | `/users/:userId/national-id` | Bearer (owner/admin) | Body: `{national_id}`. Sets `national_id` (and derived `gender`/`birth_date` in service layer). Required before `account_status` can be `'active'` (`chk_users_active_requires_national_id`) | `users` |

> `national_id` must match `^[23][0-9]{13}$` (`chk_users_national_id`).

## 2.4 Availability Check (public)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/users/check` | Public | Query `?username=` or `?email=`. Returns `{available: bool}`. Rate-limited | `users` |

## 2.5 Profile & Housemate Discovery (`profiles`, `profile_languages`)

## 3.1 Self Profile (`/me/profile`)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/me/profile` | Bearer | Own profile + spoken languages | `profiles`, `profile_languages` |
| `PATCH` | `/me/profile` | Bearer | Partial update (`display_name`, `about`, `location`, `workplace`, `profile_languages`…) | `profiles`, `profile_languages` |
| `PATCH` | `/me/profile/picture` | Bearer | Exchange for presigned upload URL; on confirm stores key in `profile_picture_url` | `profiles` |
| `PATCH` | `/me/profile/preferences` | Bearer | JSON Merge Patch (`application/merge-patch+json`) on GIN-indexed `preferences` JSONB | `profiles` |
| `PATCH` | `/me/profile/housemate` | Bearer | Toggle `open_to_housemates` | `profiles` |

## 3.2 User Profile (Admin / Owner)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/users/:userId/profile` | Bearer | Respects `is_public`. Non-owners get reduced payload when `is_public = false` | `profiles`, `profile_languages` |
| `PUT` | `/users/:userId/profile` | Bearer (owner) | First full profile save. Advances `account_status → active` if currently `incomplete_profile` (requires `national_id IS NOT NULL`) | `profiles`, `profile_languages`, `users` |
| `PATCH` | `/users/:userId/profile` | Bearer (owner/admin) | Partial update | `profiles`, `profile_languages` |
| `PATCH` | `/users/:userId/profile/picture` | Bearer (owner/admin) | Presigned URL exchange | `profiles` |
| `PATCH` | `/users/:userId/profile/preferences` | Bearer (owner/admin) | Merge-patch only. Never full replace | `profiles` |
| `PATCH` | `/users/:userId/profile/housemate` | Bearer (owner) | Toggle `open_to_housemates` | `profiles` |

## 3.3 Housemate Discovery *(Moved)*

> Moved to the `Discovery` module as `GET /discovery/matching` — see `docs/endpoints/Discovery_Endpoints.md`.

## 2.9 Landlord — `/users/:userId/landlord`

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/users/:userId/landlord` | Bearer (owner) | Promote `standard → landlord`. Body: `{owner_type, business_phone, business_name?, registration_no?}` | `landlords`, `users` |
| `GET` | `/users/:userId/landlord` | Bearer (owner/admin) | Landlord record | `landlords` |
| `PATCH` | `/users/:userId/landlord` | Bearer (owner) | Update `business_name`, `registration_no`, `about`, `business_phone` | `landlords` |

> `business_name` is required when `owner_type = agency` (`chk_landlords_agency_name`). Mirror this in the service layer.

---

# 3 · `admin/internal/management` *(Top-Level Admin Module)*

> **Prefix:** `/admin/*` (all endpoints require `Bearer` JWT + `@Roles('admin')`, except `GET /admin/staff` which allows `@Roles('admin', 'moderator')`). Critical roles (`admin`, `moderator`, `staff`) are verified live against PostgreSQL in `RolesGuard`.

## 3.1 Admin User Management (`/admin/users`)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/admin/users` | Bearer (`admin`) | Keyset-paginated user list (excludes `-1` sentinel). Filter: `search`, `role_type`, `account_status`, `is_locked` | `users`, `user_credentials` |
| `GET` | `/admin/users/:userId` | Bearer (`admin`) | Full user record + credential lockout metadata | `users`, `user_credentials` |
| `PATCH` | `/admin/users/:userId` | Bearer (`admin`) | Edit `user_name`, `email`, `phone_number`, `national_id` (re-derives `gender`/`birth_date`) | `users` |
| `PATCH` | `/admin/users/:userId/status` | Bearer (`admin`) | Force `account_status` transition; revokes sessions on `suspended`/`deactivated` (blocks self & last active admin) | `users`, `user_sessions` |
| `DELETE` | `/admin/users/:userId` | Bearer (`admin`) | Physical delete when no restricting records exist (`409` if contracts/assignments exist; blocks self & last active admin) | `users` |
| `DELETE` | `/admin/users/:userId/lockout` | Bearer (`admin`) | Clear account lockout (`failed_attempts = 0`, `last_failed_at = NULL`, `locked_until = NULL`) | `user_credentials` |

## 3.2 Staff (`/admin/staff`)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/admin/staff` | Bearer (`admin`) | Create active staff user end-to-end (no email verification needed) | `users`, `user_credentials`, `staff` |
| `GET` | `/admin/staff` | Bearer (`admin`/`moderator`) | Keyset-paginated list. Filter: `status`, `search`, `min_salary`, `max_salary` | `staff`, `users` |
| `PATCH` | `/admin/staff/:staffId` | Bearer (`admin`) | Update `job_title`, `salary`, `working_hours`, `status` (revokes sessions if `inactive`) | `staff`, `user_sessions` |
| `DELETE` | `/admin/staff/:staffId` | Bearer (`admin`) | Soft-offboard (`status = inactive`) and revoke active sessions | `staff`, `user_sessions` |

## 3.3 Moderators (`/admin/moderators`)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/admin/moderators` | Bearer (`admin`) | Create active moderator end-to-end with `scope` and `can_*` flags | `users`, `user_credentials`, `moderators` |
| `GET` | `/admin/moderators` | Bearer (`admin`) | Keyset-paginated list. Filter: `scope`, `account_status`, `search` | `moderators`, `users` |
| `PATCH` | `/admin/moderators/:moderatorId` | Bearer (`admin`) | Update `scope` and any `can_*` permission flag | `moderators` |
| `DELETE` | `/admin/moderators/:moderatorId` | Bearer (`admin`) | Delete `moderators` row, revert `users.role_type` to `standard`, revoke sessions | `moderators`, `users`, `user_sessions` |

## 3.4 Super-Admins (`/admin/admins`)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/admin/admins` | Bearer (`admin`) | Create active super-admin end-to-end | `users`, `user_credentials`, `admins` |
| `GET` | `/admin/admins` | Bearer (`admin`) | Keyset-paginated list of super-admins. Filter: `account_status`, `search` | `admins`, `users` |
| `DELETE` | `/admin/admins/:adminId` | Bearer (`admin`) | Demote admin to `standard` and revoke sessions (blocks self & last active admin) | `admins`, `users`, `user_sessions` |

> **Admins (`admins`):** `admins.permissions` was dropped in migration `0010`; admin accounts hold `role_type = 'admin'` and a row in `admins (admin_id, updated_at)`.
> *(Universities/campuses, landlords admin overrides, and cross-domain SQL-view dashboards are deferred to dedicated slices.)*

---

# Account Status Machine

```
pending_verification (default)
        │  POST /auth/verify-email
        ▼
 incomplete_profile
        │  PUT /users/:userId/profile (requires national_id IS NOT NULL)
        ▼
      active  ◄────────────────────────────────────────┐
        │                                               │
        ├── PATCH /admin/users/:userId/status           │ reactivate
        │   ├── suspended ──────────────────────────────┘
        │   └── deactivated (used when contracts exist and block physical delete)
```

---

# Key Constraint Cheatsheet

| Field | Rule | Enforced by |
| --- | --- | --- |
| `user_name` | ≥ 3 chars, case-insensitive unique | `chk_users_username_len` + `citext UNIQUE` |
| `national_id` | 14 digits, starts with 2 or 3; required when `account_status = 'active'` | `chk_users_national_id` + `chk_users_active_requires_national_id` |
| `business_name` | Required when `owner_type = agency` | `chk_landlords_agency_name` |
| `salary` | ≥ 0 | `chk_staff_salary` |
| `working_hours` | 1–168 | `chk_staff_working_hours` |
| `refresh_token_hash` | 64-char SHA-256 hex (`CHAR(64)`), unique | `uq_sessions_token_hash` |
| `code_hash` | 64-char SHA-256 hex (`CHAR(64)`) | Column type `CHAR(64)` |
| `rating_value` | 0.00–5.00 | `chk_profiles_rating_range` |
| Subtype disjointness | Subtype insert requires matching `users.role_type` | `enforce_subtype_disjointness()` triggers |

---

# Sensitive Fields — Never Expose

| Field | Notes |
| --- | --- |
| `password_hash` | Never returned |
| `refresh_token_hash` | Never returned |
| `code_hash` | Never returned |
| `national_id` | Owner + admin only. Omit from all list endpoints |
| `salary` | Admin / moderator only |
| `failed_attempts`, `locked_until` | Admin only |

---

# Pagination

All list endpoints use **keyset pagination** on `(created_at, user_id)` — never `LIMIT/OFFSET` — to align with the partial index shapes and avoid drift on large tables.

```
GET /users?after_created_at=2024-01-01T00:00:00Z&after_id=4200&limit=25
```

---

# Endpoint Summary

| # | Internal Sub-module | Prefix(es) | Endpoints | Auth |
| --- | --- | --- | ---:| --- |
| 1 | `auth` | `/auth/*`, `/me/sessions`, `/me/oauth`, `/users/:id/sessions`, `/users/:id/oauth` (+ guards/RBAC) | 22 | Mixed |
| 2 | `users` | `/me`, `/users/*`, `/me/profile/*`, `/users/:id/profile/*`, `/users/:id/landlord` | 22 | Mixed (1 public) |
| 3 | `admin` | `/admin/users/*`, `/staff/*`, `/moderators/*`, `/universities/*`, `/admin/universities/*` | 19 | Mixed (2 public) |
| | **Total** | | **64** | |

---

# Out of Scope (separate modules)

The following are intentionally excluded — they belong to other business domain modules:

- **Properties** — Listings, apartments, rooms, amenities, verifications
- **Viewings** — Viewing requests & appointments
- **Rentals** — Applications, contracts, extensions
- **Reviews** — note: `profiles.rating_value` is a cached column (`0.00`–`5.00`); no direct write endpoint exists on the Identity side
- **Discovery** — Search, matching, planned posts & proposals
- **Operations** — Staff assignments & schedules
- **Communication / Maintenance** — Deferred empty scaffolds
