# Rentals

Other business modules may import `RentalsModule`, inject its exported `RentalsFacade`, and use contracts in `public/`.

Internal features:
- `applications/`: Rental applications and permitted transitions. A pending application does not reserve accommodation.
- `contracts/`: Agreed terms, required acceptances, confirmation, cancellation, and historical snapshots.
- `availability/`: Authoritative reservations, rental blocks, overlap checks, and calendar queries. All allocation-changing paths must share the locking strategy.
- `stays/`: Actual occupants and recorded move-in/out dates, kept separate from planned contract dates. Provide occupancy facts to Reviews.
- `extensions/`: Extension requests and atomic agreement/reservation amendments. Implement after the core confirmation journey.
- `landlord-intake/`: Landlord dashboard queue of incoming applications and extension requests on their verified properties.

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
