# Technology Guide: JWT, Argon2 & Google OAuth

## 1. Stack Overview

Authentication, password security, sessions, and role-based access control live in `src/modules/identity/internal/auth/` and protect the entire application via global guards in `src/app.module.ts`.

| Library | Purpose |
| --- | --- |
| **`@nestjs/jwt`** | Signs and verifies short-lived Bearer access tokens (`JWT_SECRET`, `JWT_ACCESS_TTL_MINUTES`, default 15m) |
| **`argon2`** | Password hashing and verification (memory-hard Argon2id) |
| **`google-auth-library`** | Verifies Google ID tokens for Sign-In, sign-up completion, and account linking (`GOOGLE_CLIENT_IDS`) |
| **`zod`** | Validates decoded JWT access token claims (`sub`, `user_id`, `session_id`, `roles`, optional `auth_time`) |

---

## 2. Guard Chain & Decorators

1. **`JwtAuthGuard`** (`APP_GUARD` #1): Stateless Bearer verification; skips `@Public()` routes; attaches `AuthenticatedUser` (`{ userId, sessionId, roleType, roles, authTime? }`) to `request.user` for `@CurrentUser()`.
2. **`AppThrottlerGuard`** (`APP_GUARD` #2): Rate-limits authenticated callers by `user:<id>` and anonymous callers by `ip:<addr>`.
3. **`RolesGuard`** (`APP_GUARD` #3): Runs live PostgreSQL role and active-account checks for `@Roles(...)`.

---

## 3. Sessions, Cookies & Google OAuth Flow

- **Access + refresh split:** Short-lived Bearer access token in memory on the client; opaque refresh token stored in an **HttpOnly cookie** and tracked in `user_sessions` (`SESSION_TTL_DAYS`, default 30).
- **Brute-force lockout:** Configurable via `LOGIN_MAX_FAILED_ATTEMPTS` (default 5) and `LOGIN_LOCK_MINUTES` (default 15); admins can unlock accounts via `DELETE /api/v1/admin/users/:userId/lockout`.
- **Google OAuth:**
  - `GET /auth/oauth/nonce` issues a short-lived nonce.
  - `POST /auth/oauth/google` verifies the ID token and either logs the user in (setting the refresh cookie) or returns `signup_required` + a signed ticket (`OAUTH_TICKET_SECRET`, `OAUTH_TICKET_TTL_MINUTES`).
  - `POST /auth/oauth/complete-signup` finishes registration with required fields (`national_id`).
  - `GET/POST/DELETE /me/oauth-accounts*` manage account linking (linking requires recent `auth_time`).
- **Scheduled pending-account cleanup:** `GET /api/v1/internal/cron/purge-pending-users` (configured in `vercel.json` at `0 3 * * *`) is protected by `CRON_SECRET` and purges unverified pending users older than `PENDING_ACCOUNT_TTL_DAYS`.

---

## 4. Security Rules

- `env.schema.ts` rejects default `JWT_SECRET` / `OAUTH_TICKET_SECRET` values in production and requires them to be distinct.
- Never log passwords, OTPs, refresh tokens, or Authorization headers (sanitized in `src/platform/logger/logger.module.ts`).
