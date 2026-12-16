# Properties

Other business modules may import `PropertiesModule`, inject its exported `PropertiesFacade`, and use contracts in `public/`.

Internal features:

- `inventory/`: Apartments, photos, private rooms (`capacity = 1`; `rooms.rent` was dropped in migration `0010`), amenities, and `apartment_amenities` (`quantity`). Capacity edits must be checked against existing rental commitments through an agreed workflow.
- `listings/`: Listing descriptions, pricing (`rent`, `deposit`, `payment_frequency`), `rental_mode` (`'whole' | 'rooms'`), and publication state. Publication is gated on passed verification.
- `verification/`: Split workflow (`0008`) separating landlord `verification_requests` (dispatched via `OperationsFacade` with `assignment_id`) from `apartment_verifications` inspection reports (`PK = request_id`).

_Note: Landlord application intake is located in the Rentals module (`src/modules/rentals/internal/landlord-intake/`) to guarantee acyclic architecture (`Rentals -> Properties`)._

## Database tables

Currently in PostgreSQL (migrations `0002`, `0008`, `0010` — **8 tables**):

- `apartments`
- `apartment_photos`
- `rooms`
- `amenities`
- `apartment_amenities`
- `verification_requests`
- `apartment_verifications`
- `listings`

> **Planned in ERD (not yet migrated):** `NEAR` (apartment–campus proximity).

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
