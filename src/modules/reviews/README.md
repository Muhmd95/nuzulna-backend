# Reviews

Other business modules may import `ReviewsModule`, inject its exported `ReviewsFacade`, and use contracts in `public/`.

Internal features:
- `property-reviews/`: Standalone `property_reviews` (one per `contract_id`). Reviewer identity and reviewed apartment are derived via `contract_id -> contracts.rental_application_id -> rental_applications -> listings.apartment_id`.
- `people-reviews/`: Standalone `person_reviews` (one per `(reviewed_user_id, contract_id)`). Eligibility requires overlapping `contracts` for the same `apartment_id` (via Rentals), plus application-enforced anti-self-review (`reviewer_id != reviewed_user_id`).

## Database tables

Currently in PostgreSQL (migration `0009`, superseding `0005` — **2 tables**):
- `property_reviews`
- `person_reviews`

> The `reviews` superclass and `reviewer_id` column were dropped in migration `0009`.

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
