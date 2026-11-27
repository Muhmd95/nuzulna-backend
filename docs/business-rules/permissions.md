# Permissions — implementation backlog

Authentication and authorization are not implemented in code yet. Business
controllers have no handlers until their permissions and validation are added.

The current database enforces:
- Disjoint role subtypes (`landlords`, `staff`, `moderators`, `admins`) against
  `users.role_type` via `BEFORE INSERT` triggers (`enforce_subtype_disjointness()`).
  `students` was dropped in migration `0010`.
- `admins.permissions` was dropped in migration `0010` (`admins` acts via role);
  `moderators` retains `scope` and granular `can_*` boolean flags.
- `users.account_status` defaults to `'pending_verification'`, and `'active'`
  requires `national_id IS NOT NULL` (`chk_users_active_requires_national_id`).

For every operation, record actor, ownership/assignment checks, visible fields,
transition conditions, and denial behavior. Hidden frontend buttons are
insufficient.

Staff-mediated workflows remain the product direction. `Communication` and
`Maintenance` scaffolds remain empty/deferred with no database tables, and
`Platform/notifications` table persistence is planned for a later migration.
