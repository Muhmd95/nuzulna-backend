# Availability Rules

Availability and double-booking prevention are enforced directly inside PostgreSQL and exposed through `Rentals`.

## Implemented Rules (`20261216213000_rentals_foundation`)

- **Source of truth:** `contracts` (there is no `calendar_entries` or `stays` table).
- **Interval semantics:** Half-open `[planned_start, planned_end)` — back-to-back contracts where `existing.planned_end = new.planned_start` do **not** overlap. Overlap predicate:
  ```sql
  c.planned_start < p_end AND p_start < c.planned_end
  ```
- **Blocking status:** Strictly `c.status = 'active'`. Cancelled, completed, or soft-deleted contracts do not block availability.
- **No turnaround gap:** Availability checks apply directly to the requested `[start, end)` window.
- **Atomicity & concurrency control:** Trigger `trg_contracts_enforce_availability` (`BEFORE INSERT OR UPDATE OF status, planned_start, planned_end ON contracts`) acquires `pg_advisory_xact_lock(v_apartment_id)` and calls `is_listing_available(...)`, raising SQLSTATE `23P01` (`exclusion_violation`) when a conflicting active contract exists.
- **Co-living & whole-apartment rules:** Handled inside `is_listing_available(...)` and `get_unavailable_listing_ids(...)` using the listing's `rental_mode` / room scoping on the same `apartment_id`.

## API & Cross-Module Exposure

- Public/HTTP endpoint: `GET /api/v1/rentals/listings/:listingId/availability` (`src/modules/rentals/internal/contracts/contracts.controller.ts`).
- Facade methods (`src/modules/rentals/rentals.facade.ts`):
  - `isListingAvailable(listingId, start, end)`
  - `findUnavailableListingIdsInWindow(listingIds, start, end)`
- Enforced automatically during contract confirmation (`rentals_approve_application`) and extension approval (`rentals_approve_extension`).

## Verification

Concurrency, boundary conditions, and `23P01` conflict enforcement are verified against real PostgreSQL in `test/database/rentals-foundation.db-spec.ts` and `test/rentals.e2e-spec.ts`.
