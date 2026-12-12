# Identity

Other business modules may import `IdentityModule` and inject `IdentityFacade`, or import public auth contracts from `public/` (`auth.decorators.ts`, `auth.types.ts`, `auth.crypto.ts`).

## Internal Features

- `auth/`: Registration (standard & landlord), email OTP verification, login/logout/refresh sessions, password reset, global `JwtAuthGuard` and `RolesGuard` (`guards/`), and Argon2id / Egyptian national ID domain helpers (`domain/`).
- `users/`: Self-service profiles (`/api/v1/me/profile*`), Cloudinary avatar upload/delete, public/reduced profile views (`/api/v1/users/:userId/profile`), and landlord profile lookup (`/api/v1/me/landlord`). *(Housemate/people discovery moved to `discovery/matching` at `/api/v1/discovery/matching`.)*

*(Super-admin back-office management for users, staff, moderators, and admins lives in the top-level `src/modules/admin/` module so `Identity` remains dependency-free.)*

## Database Tables

PostgreSQL identity tables (**13 tables**):
- `users` *(includes deleted-user sentinel `user_id = -1`; `national_id` is `NOT NULL` since migration `0013`)*
- `profiles` *(activates `incomplete_profile -> active` on insert via trigger in migration `0016`)*
- `profile_languages`
- `user_credentials`
- `oauth_accounts`
- `user_sessions`
- `verification_tokens`
- `universities`, `campuses`
- `landlords`, `staff`, `moderators`, `admins` *(disjoint subtypes enforced by `enforce_subtype_disjointness()`)*
