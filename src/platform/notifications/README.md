# Platform Notifications

Technical infrastructure module responsible for storing in-app `NOTIFICATION` records and managing read receipts.

## Responsibilities

- Exposes endpoints:
  - `GET /api/v1/notifications` — List notifications for the authenticated user.
  - `PATCH /api/v1/notifications/:id/read` — Mark notification as read.
- Event-driven consumption: Listens to decoupled domain events (`application_submitted`, `viewing_scheduled`, `contract_confirmed`, `review_unlocked`, `proposal_created`) without importing business domain logic.
