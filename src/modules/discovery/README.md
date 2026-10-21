# Discovery

This module currently has no cross-module callable API. Add a facade only when a real consumer needs one.

Internal features:
- `accommodation-search/`: Compose published property results with rental availability through public module interfaces. Properties must not import Rentals for search.

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
