# Rentals

Other business modules may import `RentalsModule`, inject its exported `RentalsFacade`, and use contracts in `public/`.

Internal features:

- `applications/`: Rental applications (`rental_applications`, optional `assignment_id` FK to `staff_assignments`). A pending application does not reserve accommodation.
- `contracts/`: Agreed terms (`contract_terms` as GIN-indexed `jsonb` in `0010`), `contract_events` audit log, `ON DELETE RESTRICT` on `rental_application_id`, and `'deleted'` soft-delete status.
- `availability/`: Authoritative availability and conflict checks queried directly against `contracts` (`planned_start`, `planned_end`, `status`) joined to `rental_applications` and `listings` (`calendar_entries` was removed from scope). All contract-changing paths must share the locking strategy.
- `stays/`: Co-living overlap queries computed directly from overlapping `contracts` for the same `apartment_id` (`stays` table was removed from scope). Provides overlap facts to Reviews.
- `extensions/`: Extension requests (`extension_requests`) and atomic `contracts.planned_end` amendments after conflict checks. _(Note: `extension_requests.assignment_id` FK to `staff_assignments` is planned for a later migration.)_
- `landlord-intake/`: Landlord dashboard queue of incoming applications and extension requests on their properties.

## Database tables

Currently in PostgreSQL (migrations `0004`, `0010` — **4 tables**):

- `rental_applications`
- `contracts`
- `contract_events`
- `extension_requests`

> `calendar_entries` and `stays` are not in the database; availability and co-living overlaps are queried directly via `contracts`.

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
