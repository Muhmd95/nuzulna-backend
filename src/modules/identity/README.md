# Identity

Other business modules may import `IdentityModule` and inject its exported `IdentityFacade`.

Internal features:
- `auth/`: Authentication, credentials, OAuth, sessions, verification tokens, and authorization guards/RBAC.
- `users/`: End-user account lifecycle (`account_status` defaults to `'pending_verification'`; `'active'` requires `national_id`), public/private profiles, JSONB preferences (GIN-indexed), normalized spoken languages, and landlord self-service.
- `admin/`: Back-office role provisioning (`staff`, `moderators`, `admins`) enforced by `BEFORE INSERT` triggers (`enforce_subtype_disjointness()`), admin user moderation, and university/campus reference directory.

## Database tables

Currently in PostgreSQL (migrations `0001`, `0007`, `0010` — **13 tables**):
- `users` *(includes legacy deleted-user sentinel `user_id = -1`)*
- `profiles`
- `profile_languages`
- `user_credentials`
- `oauth_accounts`
- `user_sessions`
- `verification_tokens`
- `universities`
- `campuses`
- `landlords`
- `staff`
- `moderators`
- `admins`

> `students` and `admins.permissions` were dropped in migration `0010`.

`auth/` contains the active auth workflows (`/api/v1/auth/*`). `users/` and `admin/` are clean wired scaffolds ready for feature implementation; do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
