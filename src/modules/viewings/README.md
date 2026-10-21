# Viewings

Other business modules may import `ViewingsModule`, inject its exported `ViewingsFacade`, and use contracts in `public/`.

Internal features:
- `requests/`: Viewing request lifecycle and assigned staff. Viewings do not reserve rental capacity.
- `scheduling/`: Appointments, rescheduling history, staff availability, and outcomes.

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
