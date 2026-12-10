# Admin

Top-level back-office module for super-admin operations (`/api/v1/admin/*`). Positioned at the top of the module DAG so it can coordinate with `Identity` and future domain modules / SQL dashboard views without creating dependency cycles.

## Internal Features

- `management/`:
  - **Users (`/api/v1/admin/users`)**: keyset-paginated list/search, user detail, edit core fields, force `account_status` transitions (revoking sessions on `suspended`/`deactivated`), permanent delete, and lockout reset. Protects self-lockout, last active admin, and the `-1` deleted-user sentinel.
  - **Staff (`/api/v1/admin/staff`)**: provision active staff accounts, list with status/search/`min_salary`/`max_salary` filters (`admin` + `moderator`), update HR details, and soft-offboard (`inactive`).
  - **Moderators (`/api/v1/admin/moderators`)**: provision active moderators, list, update `scope` and `can_*` flags, and revoke role back to `standard`.
  - **Admins (`/api/v1/admin/admins`)**: provision super-admins, list, and demote back to `standard` (blocks self and last active admin).

## Planned

- `dashboard/`: Read-only platform aggregation endpoints backed by PostgreSQL views / materialized views.
