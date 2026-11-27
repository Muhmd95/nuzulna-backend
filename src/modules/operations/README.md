# Operations Module

The Operations module coordinates staff work dispatch, task queues, and staff working hours/availability.

## Boundaries & Principles

- **Lean & Cycle-Free**: Depends only on `Identity` for staff/moderator lookup.
- **Assignment Integration**: Operations owns `staff_assignments` (`concern_code`: `verification`, `viewing`, `application`, `extension`, `maintenance`, `conversation`) and append-only `assignment_events` (`concern_code` was dropped from `assignment_events` in migration `0010`). Calling modules store a nullable unique `assignment_id` FK (`verification_requests`, `viewing_requests`, `rental_applications`; planned for `extension_requests` in a future migration).
- **External Integration**: Other modules inject `OperationsFacade` to create staff assignments without Operations having compile-time dependencies on those callers.

## Database tables

Currently in PostgreSQL (migrations `0003`, `0010` — **2 tables**):
- `staff_assignments`
- `assignment_events`
