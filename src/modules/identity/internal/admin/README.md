# Admin

Back-office role provisioning, user moderation, and academic directory management.

Owns:
- `staff`
- `moderators`
- `admins`
- `universities`
- `campuses`
*(Plus admin moderation operations over `users` and `user_credentials` lockout resets.)*

Structure:

`Controller -> Service -> Repository`

- `admin.controller.ts`: HTTP input/output (`/staff/*`, `/moderators/*`, `/admin/users/*`, `/universities/*`, `/admin/universities/*`). No business routes exposed yet.
- `admin.service.ts`: Staff/moderator provisioning, role/status moderation, and university directory workflows.
- `admin.repository.ts`: PostgreSQL access via `PrismaService` (respecting `enforce_subtype_disjointness()` triggers).
- `admin.module.ts`: Registers the three classes; exports `AdminService` for `IdentityFacade`.
