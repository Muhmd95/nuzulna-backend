# Reviews

Other business modules may import `ReviewsModule`, inject its exported `ReviewsFacade`, and use contracts in `public/`.

Internal features:
- `property-reviews/`: Property review eligibility, submission, duplicate limits, and publication. Obtain authoritative stay facts from Rentals.
- `people-reviews/`: People review eligibility based on actual shared occupancy, self-review checks, and duplicate limits.

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
