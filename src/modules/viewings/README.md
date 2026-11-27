# Viewings

Other business modules may import `ViewingsModule`, inject its exported `ViewingsFacade`, and use contracts in `public/`.

Internal features:
- `requests/`: Viewing request lifecycle (`viewing_requests`, 1:1 per `rental_application_id`, optional `assignment_id` FK to `staff_assignments`). Viewings do not reserve rental capacity.
- `scheduling/`: Scheduled appointments (`viewing_appointments`, `request_id` PK as of migration `0008`), staff availability, and outcomes (`completed`, `no_show`, `cancelled`).

## Database tables

Currently in PostgreSQL (migrations `0006`, `0008` — **2 tables**):
- `viewing_requests`
- `viewing_appointments`

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
