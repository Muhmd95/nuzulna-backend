# Permissions & Authorization

## Implemented Guard Pipeline

Two global `APP_GUARD`s are registered in order in `src/modules/identity/identity.module.ts`:

1. **`JwtAuthGuard`** (`src/modules/identity/internal/auth/guards/jwt-auth.guard.ts`)
   - Skips routes/controllers marked with `@Public()`.
   - Validates `Authorization: Bearer <token>` statelessly and attaches `request.user` (`{ userId, sessionId, roleType, roles }`) for `@CurrentUser()`.
   - Fails with `401` (`MISSING_ACCESS_TOKEN`, `INVALID_ACCESS_TOKEN`, or `INVALID_OR_EXPIRED_ACCESS_TOKEN`).
2. **`RolesGuard`** (`src/modules/identity/internal/auth/guards/roles.guard.ts`)
   - Enforces `@Roles(...)` metadata (method-level overrides class-level). Routes without `@Roles(...)` allow any authenticated caller.
   - **Stage 1 (Fast JWT check):** Rejects mismatched roles immediately with `403 INSUFFICIENT_ROLE` without querying PostgreSQL. Non-critical roles (`standard`, `landlord`) pass statelessly.
   - **Stage 2 (Live DB check for critical roles):** For `admin`, `moderator`, and `staff`, queries `users` selecting **only** the single matching subtype table (`admins`, `moderators`, or `staff`) and verifies:
     - `users.account_status === 'active'` (otherwise `403 ACCOUNT_UNAVAILABLE`)
     - Live `users.role_type` matches the expected role
     - Matching subtype row exists (and `staff.status === 'active'` for staff).

## Database-Enforced Invariants

- Disjoint role subtypes (`landlords`, `staff`, `moderators`, `admins`) against `users.role_type` via `BEFORE INSERT` triggers (`enforce_subtype_disjointness()`). `students` was dropped in migration `0010`.
- `admins.permissions` was dropped in migration `0010` (`admins` acts as the unconditional super-role); `moderators` retains granular `can_*` boolean flags (`can_assign_staff`, `can_verify_apartments`, `can_moderate_reviews`, `can_moderate_listings`, `can_manage_users` — `scope` and `can_verify_students` were removed).
- `users.national_id` is `NOT NULL` and unique (`^[23][0-9]{13}$`, migration `0013`).
- `users.account_status` defaults to `'pending_verification'`; completing a profile inserts into `profiles` and automatically activates `incomplete_profile -> active` via `trg_profiles_activate_user` (migration `0016`).
- Admin-provisioned `staff`, `moderators`, and `admins` are created directly as `active` with `email_verified_at` set.

## Remaining Backlog

- Granular `moderators.can_*` permission guard for moderator workflows in Operations, Properties, Rentals, Viewings, and Reviews.
- Ownership and assignment checks per domain endpoint as F3–F10 are implemented.
- Hidden frontend buttons are never sufficient; every mutating or sensitive route must enforce authorization server-side.
