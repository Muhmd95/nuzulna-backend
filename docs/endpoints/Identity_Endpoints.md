# Nuzulna — Identity API Reference

> **Status:** Live — matches `src/modules/identity/internal/auth/auth.controller.ts` (20 routes) and `src/modules/identity/internal/users/users.controller.ts` (8 routes).  
> Super-admin user/staff/moderator/admin management lives in [Admin_Endpoints.md](./Admin_Endpoints.md).

## Base URL & Auth

- Base path: `/api/v1`
- Authenticated routes require `Authorization: Bearer <access_token>`.
- Refresh tokens are stored in HttpOnly cookies (`credentials: 'include'` on login, OAuth login/complete-signup, refresh, logout, and change-password).
- Global guards: `JwtAuthGuard` -> `AppThrottlerGuard` -> `RolesGuard`.

## Schema Alignment

- **11 owned tables:** `users`, `profiles`, `profile_languages`, `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`, `landlords`, `staff`, `moderators`, `admins`.
- **Dropped legacy schema:** `students` (`0010`), `universities`, `campuses`, and `admin_permission` enum (`20261220001500`); `moderators.scope` (`0018`); `users.phone_number` moved to `profiles.phone_number` (`0019`).
- **Activation invariant:** `users.national_id` is `NOT NULL` and format-validated; `trg_profiles_activate_user` activates pending accounts when the required profile fields are saved.
- **Disjoint role subtypes:** `enforce_subtype_disjointness()` prevents a user from belonging to multiple privileged subtype tables (`landlords`, `staff`, `moderators`, `admins`).

---

## 1. Authentication, OAuth, Sessions & Internal Cron (`internal/auth`)

| Method | Path | Auth | Status | Description |
| --- | --- | --- | :---: | --- |
| `POST` | `/auth/register` | `@Public()` | 201 | Register a standard user account and send email verification OTP |
| `POST` | `/auth/register/landlord` | `@Public()` | 201 | Register a landlord account (`users` + `landlords`) and send OTP |
| `POST` | `/auth/verify-email` | `@Public()` | 200 | Verify email address using `{ email, otp }` |
| `POST` | `/auth/login` | `@Public()` | 200 | Authenticate with email/password; returns access token and sets HttpOnly refresh cookie |
| `GET` | `/auth/oauth/nonce` | `@Public()` | 200 | Issue a short-lived nonce for Google Sign-In |
| `POST` | `/auth/oauth/google` | `@Public()` | 200 | Verify Google ID token; logs in (setting refresh cookie) or returns `signup_required` + signed ticket |
| `POST` | `/auth/oauth/complete-signup` | `@Public()` | 201 | Finish Google OAuth registration using ticket + required fields (e.g. `national_id`); sets refresh cookie |
| `POST` | `/auth/resend-otp` | `@Public()` | 204 | Resend email verification OTP |
| `POST` | `/auth/forgot-password` | `@Public()` | 204 | Dispatch password-reset email |
| `POST` | `/auth/reset-password` | `@Public()` | 204 | Reset password using `{ token, new_password }` |
| `POST` | `/auth/refresh` | `@Public()` | 200 | Rotate refresh cookie and issue a new access token |
| `POST` | `/auth/logout` | `@Public()` | 204 | Revoke current session and clear refresh cookie |
| `POST` | `/auth/change-password` | Bearer | 204 | Change password for authenticated user and revoke sessions / clear cookie |
| `GET` | `/me/sessions` | Bearer | 200 | List active sessions for the authenticated user |
| `DELETE` | `/me/sessions/:sessionId` | Bearer | 204 | Revoke a specific session owned by the caller |
| `DELETE` | `/me/sessions` | Bearer | 204 | Revoke all active sessions for the caller |
| `GET` | `/me/oauth-accounts` | Bearer | 200 | List linked OAuth providers for the caller |
| `POST` | `/me/oauth-accounts/google` | Bearer | 200 | Link a Google account (requires recent `auth_time`) |
| `DELETE` | `/me/oauth-accounts/google` | Bearer | 204 | Unlink the caller's Google account |
| `GET` | `/internal/cron/purge-pending-users` | `@Public()` (`CRON_SECRET`) | 200 | Scheduled Vercel cron endpoint purging expired unverified pending accounts |

*Rate limits:* Auth endpoints use strict presets (`@ThrottleStrictAuth()`, `@ThrottleAuthMutation()`, `@ThrottleEmailAction()`, `@ThrottleAuthRefresh()`) enforced by `AppThrottlerGuard`.

---

## 2. Profiles & Landlord Self-Service (`internal/users`)

| Method | Path | Auth | Status | Description |
| --- | --- | --- | :---: | --- |
| `GET` | `/me/profile` | Bearer | 200 | Get the caller's private profile (incl. languages and living preferences) |
| `PUT` | `/me/profile` | Bearer | 200 | Create/replace the caller's profile |
| `PATCH` | `/me/profile` | Bearer | 200 | Partially update the caller's profile |
| `PATCH` | `/me/profile/picture` | Bearer | 200 | Upload/replace profile picture (multipart via Cloudinary, `@ThrottleUpload()`) |
| `DELETE` | `/me/profile/picture` | Bearer | 204 | Remove profile picture from DB and Cloudinary |
| `PATCH` | `/me/profile/housemate` | Bearer | 200 | Update housemate/living preferences for Discovery matching |
| `GET` | `/users/:userId/profile` | Bearer | 200 | Get privacy-safe public profile summary for another user (never exposes email, phone, or `national_id`) |
| `GET` | `/me/landlord` | Bearer (`landlord`) | 200 | Get the authenticated landlord's subtype metadata |

---

## 3. `IdentityFacade` (`src/modules/identity/identity.facade.ts`)

Read-only cross-module boundary (zero outgoing module dependencies):
- `getProfileForMatching(userId)` — Used by `Discovery` matching
- `findPublicPeopleKeyset(input)` — Privacy-safe keyset search over profiles for `Discovery`
- `getPublicUserSummaries(userIds)` — Batch privacy-safe summaries (`user_id`, `display_name`, `profile_picture_url`, `rating_value`)

---

## Endpoint Summary

| Sub-module | Endpoints | Public | Authenticated |
| --- | :---: | :---: | :---: |
| `internal/auth` | 20 | 13 *(incl. cron)* | 7 |
| `internal/users` | 8 | 0 | 8 |
| **Total** | **28** | **13** | **15** |
