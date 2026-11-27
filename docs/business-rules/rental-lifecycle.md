# Rental lifecycle — rules to adopt

`rental_applications` request accommodation (1:1 optional `viewing_requests`,
nullable `assignment_id` FK to `staff_assignments`). `contracts` preserve agreed
terms (`agreed_rent`, `deposit_amount`, `contract_terms` `jsonb`, `planned_start`,
`planned_end`, `actual_move_in`, `actual_move_out`), and `contract_events`
record lifecycle audit events. `contracts.rental_application_id` is `UNIQUE` and
`ON DELETE RESTRICT` (soft delete uses `status = 'deleted'`).

`extension_requests` amend `contracts.planned_end` upon approval. Note: linking
`extension_requests` to `staff_assignments` via `assignment_id` is planned for a
later migration.

There are no separate `calendar_entries` or `stays` tables; confirmation and
extension paths must atomically check overlapping `contracts` (joined through
`rental_applications` and `listings`) using the same PostgreSQL
transaction/locking strategy. Pending applications and viewings do not reserve
capacity. No lifecycle operation is implemented yet.
