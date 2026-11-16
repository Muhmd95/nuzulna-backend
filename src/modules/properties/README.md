# Properties

Other business modules may import `PropertiesModule`, inject its exported `PropertiesFacade`, and use contracts in `public/`.

Internal features:
- `inventory/`: Apartment, room, capacity, amenities (`PROVIDES`), and campus distances (`<NEAR>`). Capacity edits must be checked against existing rental commitments through an agreed workflow.
- `listings/`: Listing descriptions, advertised terms, and publication state. Publication is gated on approved verification.
- `verification/`: Landlord verification requests; staff inspection findings and prerequisites for listing publication. Dispatches inspection assignments via `OperationsFacade`.

*Note: Landlord application intake has been relocated to the Rentals module (`src/modules/rentals/internal/landlord-intake/`) to guarantee acyclic architecture (`Rentals -> Properties`).*

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
