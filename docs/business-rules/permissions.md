# Permissions and Access Control

## Global Guard Chain (`src/app.module.ts`)

Three global `APP_GUARD`s execute on every HTTP request, in order:

1. **`JwtAuthGuard`** (`src/modules/identity/internal/auth/guards/jwt-auth.guard.ts`):
   - Skips routes decorated with `@Public()`.
   - Verifies the `Authorization: Bearer <token>` JWT statelessly via `JwtService` and validates claims with Zod (`sub`, `user_id`, `session_id`, `roles`, optional `auth_time`).
   - Attaches `AuthenticatedUser` (`{ userId, sessionId, roleType, roles, authTime? }`) to `request.user` for `@CurrentUser()`.
2. **`AppThrottlerGuard`** (`src/platform/rate-limit/app-throttler.guard.ts`):
   - Enforces short and default sliding-window limits keyed by `user:<id>` (when authenticated) or `ip:<addr>` before any DB role lookup.
   - Respects `@SkipThrottle()` and per-endpoint presets (`@ThrottleStrictAuth()`, `@ThrottleAuthMutation()`, `@ThrottleEmailAction()`, `@ThrottleAuthRefresh()`, `@ThrottleUpload()`).
3. **`RolesGuard`** (`src/modules/identity/internal/auth/guards/roles.guard.ts`):
   - Skips routes without `@Roles(...)` or marked `@Public()`.
   - Checks the caller's live role and active status in PostgreSQL before allowing access.

## Roles & Ownership Enforcement

- **Standard / Tenant (`standard`):** Self-service profile, sessions, OAuth accounts, discovery posts/proposals, rental applications, viewings, extensions, contracts, and reviews.
- **Landlord (`landlord`):** Owns apartments, rooms, photos, amenities, virtual tours, verification requests, listings, and landlord approval/refusal decisions for applications, viewings, and extensions.
- **Staff (`staff`):** Accesses assigned work queue (`operations/me/*`, `staff/verification-requests*`, `rentals/staff/*`).
- **Moderator (`moderator`):** Manages operations dispatch (`operations/assignments*`, `operations/staff*`), verification/listing moderation, and rental assignment queues.
- **Admin (`admin`):** Full super-admin portal (`/admin/*`), catalog amenities CRUD, dashboard stats & reports, plus override access on verification assignment and apartment inventory/tour management routes.
- **Internal cron:** `GET /api/v1/internal/cron/purge-pending-users` is guarded by `CRON_SECRET`.

Ownership, actor role, and assignment checks are implemented across all live modules (`Identity`, `Admin`, `Operations`, `Properties`, `Discovery`, `Rentals`, `Reviews`, `Platform/notifications`) both in services and in PostgreSQL lifecycle functions.

## Database Invariants

- **Disjoint role subtypes:** `enforce_subtype_disjointness()` trigger ensures a `users` row cannot belong to multiple privileged subtype tables (`landlords`, `staff`, `moderators`, `admins`).
- **Admin permissions simplified:** `admins.permissions` and the `admin_permission` enum were dropped (`20261220001500`); all rows in `admins` have uniform super-admin authority.
- **Moderator flags:** `moderators` stores boolean `can_assign_staff`, `can_verify_apartments`, and `can_moderate_listings` columns (editable via `PATCH /admin/moderators/:moderatorId`).
- **Identity validation:** `users.national_id` is `NOT NULL` and format-constrained; `trg_profiles_activate_user` activates pending users upon profile completion.

## Remaining Backlog

- **Granular `moderators.can_*` enforcement:** A guard checking individual `can_assign_staff`, `can_verify_apartments`, and `can_moderate_listings` flags is not yet wired into `Operations`, `Properties`, or `Rentals` — those routes currently authorize via `@Roles('moderator', 'admin')` (or `@Roles('moderator')`).
