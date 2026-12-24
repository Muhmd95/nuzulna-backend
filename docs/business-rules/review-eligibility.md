# Review Eligibility

Review eligibility is fully implemented in `src/modules/reviews/` (`property-reviews` and `people-reviews`) via `RentalsFacade`, with database triggers synchronizing cached ratings (`20261217031500_reviews_indexes_and_triggers`).

## Schema Shape

- Standalone tables `property_reviews` and `person_reviews` (no `reviews` superclass).
- Both reference `contracts.contract_id`; author and target apartment/user context is resolved through `contracts` -> `rental_applications` -> `listings`.

## Implemented Eligibility Rules

### Property Reviews (`PropertyReviewsService`)
- Caller must hold the `standard` role.
- Caller must be the contract's `tenantUserId`.
- Contract must have **`status === 'completed'`** (otherwise rejected with `CONTRACT_NOT_COMPLETED`).
- Enforces uniqueness per contract/author at the database level.

### Person Reviews (`PeopleReviewsService`)
- **No self-reviews:** `actor.userId !== dto.reviewed_user_id` (otherwise `SELF_REVIEW_FORBIDDEN`).
- Reviewer's referenced contract must have **`status === 'completed'`**.
- **Overlapping completed stay:** Verified via `RentalsFacade.hasOverlappingCompletedContract(reviewerContractId, reviewedUserId)` — the reviewed user must hold a **distinct `completed` contract** on the same `apartment_id` whose `[planned_start, planned_end)` window overlaps the reviewer's contract (`planned_start < input.plannedEnd AND planned_end > input.plannedStart`).

## Cached Rating Synchronization

Aggregate ratings are maintained automatically inside PostgreSQL triggers on insert/update/delete — application services do not call `PropertiesFacade` or `IdentityFacade` to recalculate ratings:
- `trg_property_reviews_sync_apartment_rating` -> updates `apartments.rating`
- `trg_person_reviews_sync_profile_rating` -> updates `profiles.rating_value`

## Verification

Eligibility rules, uniqueness, and trigger-maintained rating summaries are covered by `test/database/reviews-property.db-spec.ts` and `test/database/reviews-people.db-spec.ts`. For endpoint contracts, see [Reviews_Endpoints.md](../endpoints/Reviews_Endpoints.md).
