# Nuzulna — Identity API Reference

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
├── internal/authentication   ← Auth flows, sessions, OAuth, passwords, tokens
├── internal/accounts         ← Core user CRUD, /me, status, national ID
├── internal/profiles         ← Profile CRUD, picture, preferences, housemates
├── internal/roles            ← Role subtype promotion & management
├── internal/academics        ← University directory, student verification queue
└── internal/authorization    ← Guards, decorators, RBAC (no HTTP endpoints)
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

### Student onboarding & verification

A user cannot reach the moderation queue without completing every step in order.

```mermaid
flowchart TD
    Start([User with role_type = standard]) --> PROMOTE["POST /users/:userId/student<br/>creates students row<br/>status = unverified"]
    PROMOTE --> UPDATE["PATCH /users/:userId/student<br/>optional — university_id, study_year"]
    UPDATE -->|"university_id changed<br/>status resets to unverified"| UNVERIFIED([unverified])
    UNVERIFIED --> ISSUE
    PROMOTE --> ISSUE["POST /users/:userId/student/verify-university-email<br/>OTP sent to university_email"]
    ISSUE --> CONFIRM["POST /users/:userId/student/confirm-university-email<br/>consumes token<br/>status = pending → enters moderator queue"]
    CONFIRM --> QUEUE["GET /moderation/students/pending<br/>oldest first (idx_students_pending_queue)"]
    QUEUE --> DECIDE{Moderator decision<br/>can_verify_students}
    DECIDE -->|Approve| VERIFY["POST /moderation/students/:studentId/verify<br/>status = verified<br/>verified_by + verified_at stamped"]
    DECIDE -->|Reject| REJECT["POST /moderation/students/:studentId/reject<br/>status = rejected"]
    REJECT -->|"user fixes university_email,<br/>requests new OTP"| ISSUE
    VERIFY --> DONE([Student verified — student perks unlocked])
```

> `GET /users/:userId/student` is a read-only checkpoint available at any point in this flow.

### Staff & moderator provisioning

Only admins can provision operational roles. Staff and moderator creation are end-to-end: a `users` row and the subtype row are created in one call.

```mermaid
flowchart TD
    Admin([Admin]) --> KIND{Who is being provisioned?}
    KIND -->|Staff member| STAFF["POST /staff<br/>creates users + staff row<br/>email, job_title, salary, hire_date, working_hours"]
    KIND -->|Moderator| MOD["POST /moderators<br/>creates users + moderators row<br/>email, scope, can_* flags"]
    KIND -->|Admin| PERMS["PATCH /admin/users/:userId/permissions<br/>updates admins.permissions[]"]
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

### Account deletion & recovery

Deletion in this module is a **hard physical delete** (`U-LIFE`): the `users` row is removed, owned rows cascade with it (`profiles`, `students`, credentials, sessions, tokens), and there is **no `deactivated` account status** — the only statuses are `active` and `suspended`. Because the row is gone, the email and username are freed for re-registration immediately.

```mermaid
flowchart TD
    USER([Authenticated user]) --> SELF["DELETE /me<br/>self-delete — physical<br/>users row removed"]
    USER -->|"admin acting<br/>on another user"| OTHER["DELETE /users/:userId<br/>physical delete<br/>users row removed"]
    SELF --> CASCADE["Ownership cascade:<br/>profiles, students die with the user<br/>credentials, sessions, tokens removed"]
    OTHER --> CASCADE
    CASCADE --> FREED(["Account gone — no trace<br/>email + username available again"])
    FREED -.->|"re-register"| REG["POST /auth/register<br/>same email / username succeeds"]
    USER -.->|"temporary block instead<br/>of deletion"| SUSPEND["PATCH /admin/users/:userId/status<br/>status = suspended — reversible"]
```

> Surveys about a deleted user (reviews) are a Reviews-module concern (`B2`/`B3`): reviews **by** the user cascade; reviews **about** the user survive with the target FK `SET NULL`.

---

# 1 · `identity/internal/authentication`

> **Owns:** `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`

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

---

# 2 · `identity/internal/accounts`

> **Owns:** `users` (core record)

## 2.1 Self Shortcuts (`/me`)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/me` | Bearer | Own user record (no credentials/hashes) | `users` |
| `DELETE` | `/me` | Bearer | Self-delete: **physical delete** — removes the `users` row; owned rows cascade (`profiles`, `students`) per `U-LIFE` | `users` + owned rows |

## 2.2 User CRUD (Admin / Staff)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/users` | Bearer (staff/admin) | Paginated list. Filter: `role_type`, `account_status`, `created_at` range. Keyset on `(created_at, user_id)` — no OFFSET | `users` |
| `GET` | `/users/:userId` | Bearer (owner/admin) | Full record. `national_id` gated to owner + admin | `users` |
| `PATCH` | `/users/:userId` | Bearer (owner/admin) | Update `email`, `phone_number`, `user_name`. **Never `national_id` here** | `users` |
| `DELETE` | `/users/:userId` | Bearer (admin) | **Hard delete**: physical delete — walks the ownership chain, cascading `profiles`, `students`, credentials, sessions, tokens (`U-LIFE`) | `users` + owned rows |

## 2.3 National ID (dedicated flow)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `PATCH` | `/users/:userId/national-id` | Bearer (owner/admin) | Body: `{national_id}`. Sets field; DB generated columns derive `gender` and `birth_date`. One-time — cannot be changed once set without admin override | `users` |

> `national_id` must match `^[23][0-9]{13}$`. Digit 13 (odd/even) → `gender`. Digits 1–7 → `birth_date`. All derived by the DB; the API never computes these.

## 2.4 Availability Check (public)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/users/check` | Public | Query `?username=` or `?email=`. Returns `{available: bool}`. Rate-limited | `users` |

## 2.5 Admin User Management

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/admin/users` | Bearer (admin) | Full user list, no field restrictions (including `national_id`) | `users` |
| `PATCH` | `/admin/users/:userId/status` | Bearer (admin) | Force any `account_status` transition (suspend, reactivate, etc.) | `users` |
| `PATCH` | `/admin/users/:userId/role` | Bearer (admin) | Promote or demote `role_type`. Drops old subtype row first | `users` + subtype table |
| `DELETE` | `/admin/users/:userId/lockout` | Bearer (admin) | Clear account lockout: reset `failed_attempts = 0`, clear `locked_until`. Does not reset password | `user_credentials` |

---

# 3 · `identity/internal/profiles`

> **Owns:** `profiles`

## 3.1 Self Profile (`/me/profile`)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/me/profile` | Bearer | Own profile | `profiles` |
| `PATCH` | `/me/profile` | Bearer | Partial update (display_name, about, location, workplace, languages_spoken…) | `profiles` |
| `PATCH` | `/me/profile/picture` | Bearer | Exchange for presigned upload URL; on confirm stores key in `profile_picture_url` | `profiles` |
| `PATCH` | `/me/profile/preferences` | Bearer | JSON Merge Patch (`application/merge-patch+json`). Never overwrites the whole JSONB blob | `profiles` |
| `PATCH` | `/me/profile/housemate` | Bearer | Toggle `open_to_housemates`. Affects `idx_profiles_housemate_discovery` | `profiles` |

## 3.2 User Profile (Admin / Owner)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/users/:userId/profile` | Bearer | Respects `is_public`. Non-owners get reduced payload when `is_public = false` | `profiles` |
| `PUT` | `/users/:userId/profile` | Bearer (owner) | First full profile save. Advances `account_status → active` if currently `incomplete_profile` | `profiles`, `users` |
| `PATCH` | `/users/:userId/profile` | Bearer (owner/admin) | Partial update | `profiles` |
| `PATCH` | `/users/:userId/profile/picture` | Bearer (owner/admin) | Presigned URL exchange | `profiles` |
| `PATCH` | `/users/:userId/profile/preferences` | Bearer (owner/admin) | Merge-patch only. Never full replace | `profiles` |
| `PATCH` | `/users/:userId/profile/housemate` | Bearer (owner) | Toggle `open_to_housemates` | `profiles` |

## 3.3 Housemate Discovery

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/users/housemates` | Bearer | Users with `open_to_housemates=true` AND `is_public=true`. Uses `idx_profiles_housemate_discovery`. Filter by `university_id`, `study_year` | `profiles`, `students` |

---

# 4 · `identity/internal/roles`

> **Owns:** `students`, `landlords`, `staff`, `moderators`, `admins` (subtype records)

A user holds exactly one subtype, enforced by the composite FK on `(user_id, role_type)`. Validate `role_type = standard` in the service layer before any promotion — the DB `chk_*_role` checks are the last line, not the first.

## 4.1 Student — `/users/:userId/student`

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/users/:userId/student` | Bearer (owner) | Promote `standard → student`. Body: `{university_id, university_email, study_year}`. Sets `status = unverified` | `students`, `users` |
| `GET` | `/users/:userId/student` | Bearer (owner/admin) | Student record + `status` | `students` |
| `PATCH` | `/users/:userId/student` | Bearer (owner) | Update `study_year`, `university_id`. If `university_id` changes, reset `status → unverified` to require re-verification | `students` |

## 4.2 Landlord — `/users/:userId/landlord`

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/users/:userId/landlord` | Bearer (owner) | Promote `standard → landlord`. Body: `{owner_type, business_phone, business_name?, registration_no?}` | `landlords`, `users` |
| `GET` | `/users/:userId/landlord` | Bearer (owner/admin) | Landlord record | `landlords` |
| `PATCH` | `/users/:userId/landlord` | Bearer (owner) | Update `business_name`, `registration_no`, `about`, `business_phone` | `landlords` |

> `business_name` is required when `owner_type = agency` (`chk_landlords_agency_name`). Mirror this in the service layer.

## 4.3 Staff — `/staff` (Admin only)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/staff` | Bearer (admin) | Create staff user end-to-end. Body: `{email, job_title, salary, hire_date, working_hours}` | `users`, `staff` |
| `GET` | `/staff` | Bearer (admin/mod) | List. Filter by `status` | `staff` |
| `GET` | `/staff/:staffId` | Bearer (admin/mod) | Detail. `salary` visible to admin/moderator only | `staff` |
| `PATCH` | `/staff/:staffId` | Bearer (admin) | Update `job_title`, `salary`, `working_hours`, `status` | `staff` |
| `DELETE` | `/staff/:staffId` | Bearer (admin) | Set `status = inactive` | `staff` |

## 4.4 Moderator — `/moderators` (Admin only)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/moderators` | Bearer (admin) | Create moderator. Body: `{email, scope, can_verify_students, can_verify_apartments, …}` | `users`, `moderators` |
| `GET` | `/moderators` | Bearer (admin) | List moderators | `moderators` |
| `GET` | `/moderators/:moderatorId` | Bearer (admin) | Detail + all `can_*` flags | `moderators` |
| `PATCH` | `/moderators/:moderatorId` | Bearer (admin) | Update `scope`, any `can_*` permission flag | `moderators` |
| `DELETE` | `/moderators/:moderatorId` | Bearer (admin) | Hard delete: removes the `moderators` subtype row; the base `users` row reverts to `standard` | `moderators`, `users` |

## 4.5 Admin Permissions

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `PATCH` | `/admin/users/:userId/permissions` | Bearer (admin) | Update `admins.permissions[]` array | `admins` |

---

# 5 · `identity/internal/academics`

> **Owns:** `universities`, `campuses` + student verification flow

## 5.1 University Directory

Universities are reference data provisioned by admins (or seeds). Students must reference one by `university_id` — no free-text university (U-UNI).

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/universities` | Public | List / search universities by `name` or `short_name`. Used by the student promotion form | `universities` |
| `GET` | `/universities/:universityId` | Public | Single university record (`name`, `short_name`, `location`) | `universities` |
| `POST` | `/admin/universities` | Bearer (admin) | Create university. Body: `{name, short_name?, location?}`. 409 on duplicate name | `universities` |
| `PATCH` | `/admin/universities/:universityId` | Bearer (admin) | Update `name`, `short_name`, `location` | `universities` |
| `DELETE` | `/admin/universities/:universityId` | Bearer (admin) | Remove university. Blocked while `students` rows still reference it (FK) — reassign or deactivate first | `universities`, `students` (check) |

> Campus modeling is deferred (`U-CAMP`) — no campus endpoints until the Properties/Discovery round settles it.

## 5.2 Student University Email Verification

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/users/:userId/student/verify-university-email` | Bearer (owner) | Issue `verification_tokens` (`purpose=student_university_email`). OTP to `university_email` | `verification_tokens` |
| `POST` | `/users/:userId/student/confirm-university-email` | Bearer (owner) | Consume token → `status = pending`. Enters moderator queue | `verification_tokens`, `students` |

## 5.3 Moderation Queue (Moderator access)

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/moderation/students/pending` | Bearer (mod: `can_verify_students`) | Paginated queue by `created_at ASC` (oldest first). Uses `idx_students_pending_queue` | `students` |
| `POST` | `/moderation/students/:studentId/verify` | Bearer (mod: `can_verify_students`) | Set `status=verified`, stamp `verified_by` + `verified_at` | `students` |
| `POST` | `/moderation/students/:studentId/reject` | Bearer (mod: `can_verify_students`) | Set `status=rejected`. Body: optional `{reason}` | `students` |

**Student verification machine:**

```
unverified
    │  POST confirm-university-email
    ▼
  pending  ← sits in moderator queue (idx_students_pending_queue)
    │             │
    │ verify      │ reject
    ▼             ▼
 verified      rejected
```

---

# 6 · `identity/internal/authorization`

No HTTP endpoints. Provides:

- **JWT Strategy** — validates access tokens, extracts `user_id` + `role_type`
- **Role Guard** — `@Roles('admin', 'moderator')` decorator enforcement
- **Ownership Guard** — ensures `:userId` param matches caller or caller is admin
- **Permission Guard** — checks `moderators.can_*` flags or `admins.permissions[]`
- **Account Status Guard** — blocks suspended accounts from all operations (deletion is physical, so no deactivated state exists)

---

# Account Status Machine

```
pending_verification
        │  POST /auth/verify-email
        ▼
 incomplete_profile
        │  PUT /users/:userId/profile
        ▼
      active  ◄────────────────────────────────────────┐
        │                                               │
        │  PATCH /admin/users/:userId/status            │ reactivate
        ▼                                               │
    suspended ──────────────────────────────────────────┘

  Deletion is NOT a status: DELETE /me and
  DELETE /users/:userId physically remove the row
  (owned rows cascade) — no deactivated state exists.
```

---

# Key Constraint Cheatsheet

| Field | Rule | Enforced by |
| --- | --- | --- |
| `user_name` | ≥ 3 chars, case-insensitive unique | `chk_users_username_len` + `citext UNIQUE` |
| `national_id` | 14 digits, starts with 2 or 3 | `chk_users_national_id` |
| `study_year` | 1–7 | `chk_students_year` |
| `business_name` | Required when `owner_type = agency` | `chk_landlords_agency_name` |
| `verified_by` + `verified_at` | Both required when `status = verified` | `chk_students_verified_fields` |
| `salary` | ≥ 0 | `chk_staff_salary` |
| `refresh_token_hash` | 32-byte raw SHA-256 (`bytea`) | `chk_sessions_hash_len` |
| `code_hash` | 32-byte raw SHA-256 (`bytea`) | `chk_tokens_hash_len` |
| `rating_value` | 0.00–5.00 | `chk_profiles_rating_range` |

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
GET /users?after_created_at=2024-01-01T00:00:00Z&after_user_id=4200&limit=25
```

---

# Endpoint Summary

| # | Internal Sub-module | Prefix(es) | Endpoints | Auth |
| --- | --- | --- | ---:| --- |
| 1 | `authentication` | `/auth/*`, `/me/sessions`, `/me/oauth`, `/users/:id/sessions`, `/users/:id/oauth` | 19 | Mixed |
| 2 | `accounts` | `/me`, `/users/*`, `/admin/users/*` | 10 | Mixed (1 public) |
| 3 | `profiles` | `/me/profile/*`, `/users/:id/profile/*`, `/users/housemates` | 12 | All authed |
| 4 | `roles` | `/users/:id/student`, `/users/:id/landlord`, `/staff/*`, `/moderators/*`, `/admin/users/:id/permissions` | 14 | All authed |
| 5 | `academics` | `/universities/*`, `/admin/universities/*`, `/users/:id/student/verify-*`, `/moderation/students/*` | 10 | Mixed (2 public) |
| 6 | `authorization` | *(none — infrastructure)* | 0 | — |
| | **Total** | | **65** | |

---

# Out of Scope (separate modules)

The following are intentionally excluded — they belong to other business domain modules:

- **Properties** — Listings & apartments
- **Viewings** — Viewing requests & appointments
- **Rentals** — Applications, contracts, extensions
- **Maintenance** — Maintenance requests
- **Reviews** — note: `profiles.rating_value` is **trigger-maintained** from the reviews module. No direct write endpoint exists on the Identity side
- **Discovery** — Search, matching, posts, proposals
- **Communication** — Mediated conversation threads
- **Operations** — Staff assignments & schedules
