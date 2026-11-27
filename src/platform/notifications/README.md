# Platform Notifications

Technical infrastructure module responsible for in-app notifications and read receipts.

## Responsibilities

- Planned endpoints:
  - `GET /api/v1/notifications` — List notifications for the authenticated user.
  - `PATCH /api/v1/notifications/:id/read` — Mark notification as read.
- Event-driven consumption: Listens to decoupled domain events (`application_submitted`, `viewing_scheduled`, `contract_confirmed`, `review_unlocked`, `proposal_created`) without importing business domain logic.

## Database tables

Currently in PostgreSQL (**0 tables**):
- *None yet.*

> **Planned in ERD (not yet migrated):** `NOTIFICATION` (will be added in a future migration).
