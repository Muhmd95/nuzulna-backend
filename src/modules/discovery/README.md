# Discovery

This module currently has no cross-module callable API. Add a facade only when a real consumer needs one.

Internal features:
- `search/`: Search published property listings with rental availability through public module interfaces. Properties must not import Rentals for search.
- `matching/`: Match users and students with suitable accommodation based on preferences and requirements.

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
