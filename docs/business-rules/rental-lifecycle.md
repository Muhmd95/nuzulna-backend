# Rental Lifecycle

The full rental lifecycle is implemented in `src/modules/rentals/` across four vertical slices (`applications`, `viewings`, `contracts`, `extensions`) backed by PostgreSQL functions and triggers (`20261216213000`–`20261217013000`).

## Schema Shape

- **`rental_applications`**: Links a tenant (`users`) and a `listings` record with requested dates, status (`pending` -> `landlord_approved` -> `approved` / `refused` / `withdrawn`), and nullable `assignment_id` FK to `staff_assignments`.
- **`viewing_requests` & `viewing_appointments`**: Merged into `Rentals` (`20261216225500_viewings_in_rentals`). Partial unique index `uq_viewing_requests_open_application` (`WHERE status IN ('pending', 'landlord_approved', 'approved')`) allows **one open viewing request per application**, while permitting a new request after a prior one is refused or cancelled.
- **`contracts`**: Stores `planned_start`, `planned_end`, `status` (`active`, `completed`, `cancelled`, soft-delete supported), and `contract_terms` as `TEXT` (the legacy `jsonb` type, GIN index `idx_contracts_terms`, `actual_move_in`, and `actual_move_out` were dropped in `20261216213000`).
- **`contract_events`**: Append-only audit log with `actor_user_id` FK recording lifecycle transitions.
- **`extension_requests`**: Stores proposed end date, `note`, approval status, and nullable unique `assignment_id` FK to `staff_assignments` (`20261216213000`).

## Implemented Flows

1. **Applications:** Tenant submits (`POST /rentals/applications`) or withdraws -> Landlord approves/refuses -> Moderator assigns staff -> Staff approves (atomically creates `contracts` row + `contract_events`, guarded by `trg_contracts_enforce_availability`) or refuses.
2. **Viewings:** Tenant requests viewing for an application or cancels -> Landlord approves/refuses -> Moderator assigns staff -> Staff schedules appointment (`viewing_appointments`), records outcome, or refuses.
3. **Contracts:** Public/auth availability check (`GET /rentals/listings/:listingId/availability`), read contracts/events, complete, cancel, or soft-delete (`DELETE /rentals/contracts/:contractId`).
4. **Extensions:** Tenant submits extension request for an active contract or withdraws -> Landlord approves/refuses -> Moderator assigns staff -> Staff approves (re-validates availability and atomically extends `contracts.planned_end` + logs event) or refuses.

Each lifecycle transition emits decoupled events via `NotificationEventPublisher` for in-app/Ably notifications.

## Verification

Full state transitions, triggers, and conflict cases are covered by `test/database/rentals-foundation.db-spec.ts`, `test/database/rentals-viewings.db-spec.ts`, and `test/rentals.e2e-spec.ts`. For endpoint-by-endpoint specs, see [Rentals_Endpoints.md](../endpoints/Rentals_Endpoints.md).
