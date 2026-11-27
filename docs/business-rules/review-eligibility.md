# Review eligibility — implementation requirements

`property_reviews` and `person_reviews` are standalone flattened tables
(migration `0009` dropped the `reviews` superclass and `reviewer_id`). Both link
to the reviewer's `contracts` row via `contract_id` (`ON DELETE RESTRICT`):
- **Reviewer identity**: derived via `contract_id -> contracts.rental_application_id -> rental_applications.user_id`.
- **Reviewed property**: derived via `contract_id -> contracts.rental_application_id -> rental_applications.listing_id -> listings.apartment_id`.

Eligibility rules:
- **Property reviews**: one per `contract_id` (`uq_property_reviews_contract`). Verify the reviewer's contract qualifies (not cancelled without occupancy).
- **Person reviews**: one per `(reviewed_user_id, contract_id)` (`uq_person_reviews_target_contract`). Since there is no `stays` table, shared-occupancy eligibility must be verified by joining `contracts` to find **overlapping `contracts` for the same `apartment_id`** between the reviewer and `reviewed_user_id`.
- **Anti-self-review**: must be enforced in application logic (`reviewer_id != reviewed_user_id`), since `reviewer_id` is not stored on `person_reviews`.

Rentals owns contract/overlap queries; Reviews owns review submission policy.
These rules are not implemented in the empty services yet.
