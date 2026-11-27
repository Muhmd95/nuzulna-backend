# Identity

Other business modules may import `IdentityModule`, inject its exported `IdentityFacade`, and use contracts in `public/`.

Internal features:
- `accounts/`: Account identity and lifecycle (`account_status` defaults to `'pending_verification'`; `'active'` requires `national_id`). Implement persistence and permissions before exposing account operations.
- `authentication/`: Authentication, credentials, OAuth, sessions, and verification tokens.
- `profiles/`: Public/private profile fields, JSONB preferences (GIN-indexed), and normalized spoken languages.
- `authorization/`: Permission checks, ownership verification, and access control enforcement.
- `roles/`: Disjoint role management (`landlords`, `staff`, `moderators`, `admins`) enforced by `BEFORE INSERT` triggers (`enforce_subtype_disjointness()`). Note: `students` and `admins.permissions` were dropped in migration `0010`.
- `academics/`: University and campus reference directory.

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

> `students` was dropped in migration `0010`.

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
