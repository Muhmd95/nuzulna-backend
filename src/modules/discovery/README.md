# Discovery

This module currently has no cross-module callable API. Add a facade only when a real consumer needs one.

Internal features:
- `search/`: Search published property listings (`listings`) with contract-based availability through `RentalsFacade`. Properties must not import Rentals for search.
- `matching/`: Match users with suitable accommodation or housemates based on `profiles.preferences` JSONB (`students` was dropped in migration `0010`).
- `posts/`: Customer housing-wanted posts board (`HOUSE_WANTING_POST` in ERD).
- `proposals/`: Landlord proposals submitted to housing-wanted posts (`PROPOSAL` in ERD).

## Database tables

Currently in PostgreSQL (**0 tables**):
- *None yet.*

> **Planned in ERD (not yet migrated):** `HOUSE_WANTING_POST` and `PROPOSAL` (will be added in a future migration).

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
