# Nuzulna — Reviews API Reference

> **Base URL:** `/api/v1` (global URI versioning enabled in `main.ts`; Swagger UI at `/api/docs`).
> **Auth Header:** `Authorization: Bearer <access_token>` (required unless marked **Public**).
> **Standard Status Codes:** `200` OK · `201` Created · `204` No Content · `400` Bad Request (Zod validation) · `401` Unauthorized (missing / expired token) · `403` Forbidden (insufficient role or non-owner) · `404` Not Found · `409` Conflict (duplicate review for contract/target) · `422` Unprocessable Entity (business rule / eligibility violation — e.g. uncompleted contract, self-review, or no overlapping stay) · `429` Too Many Requests

---

## Module Structure

All endpoints in this document belong to the **Reviews** module (`src/modules/reviews/`) and are handled by its internal vertical slices:

```text
Reviews Module
├── internal/property-reviews   ← Stay-verified apartment reviews (/reviews/property-reviews/*)
├── internal/people-reviews     ← Stay-verified co-tenant reviews (/reviews/people-reviews/*)
├── public/                     ← Public DTO/summary contracts for cross-module consumers
└── reviews.facade.ts           ← Cross-module entry point (no HTTP endpoints)
```

> **Cross-Module Dependencies (`test/support/module-boundaries.ts`):**
> `ReviewsModule` is allowed to import `RentalsModule` (`RentalsFacade`), `PropertiesModule` (`PropertiesFacade`), and `IdentityModule` (`IdentityFacade`). It never imports another module's `internal/` files or writes directly to `apartments` or `profiles`.

---

## Reviews Flow Overview

```mermaid
flowchart TD
    COMP([Completed Rental Contract]) --> SPLIT{Review Type?}

    SPLIT -->|Property| PROP_POST["POST /reviews/property-reviews<br/>Owner of completed contract + 4 sub-ratings (1..5)"]
    PROP_POST --> PROP_CALC["Compute rating = round1(avg(4 sub-ratings))"]
    PROP_CALC --> PROP_DB["Insert property_reviews<br/>(1 per contract_id)"]
    PROP_DB --> PROP_SYNC["DB Trigger: sync apartments.rating"]

    SPLIT -->|Co-Tenant| PER_POST["POST /reviews/people-reviews<br/>Owner of completed contract + reviewed_user_id + 4 sub-ratings"]
    PER_POST --> PER_SELF{"reviewer == reviewed_user_id?"}
    PER_SELF -->|Yes| ERR_SELF["422 SELF_REVIEW_FORBIDDEN"]
    PER_SELF -->|No| PER_OV["RentalsFacade.hasOverlappingCompletedContract<br/>Same apartment_id + overlapping [planned_start, planned_end)"]
    PER_OV -->|No| ERR_OV["422 NO_OVERLAPPING_COMPLETED_STAY"]
    PER_OV -->|Yes| PER_CALC["Compute rating = round1(avg(4 sub-ratings))"]
    PER_CALC --> PER_DB["Insert person_reviews<br/>(1 per reviewed_user_id + contract_id)"]
    PER_DB --> PER_SYNC["DB Trigger: sync profiles.rating_value"]

    PROP_SYNC --> PUB_READ["Public GET lists, details & /summary<br/>Privacy-safe author summary (Rule B03)"]
    PER_SYNC --> PUB_READ

    PROP_DB --> LIFECYCLE["Author: PATCH / DELETE own review<br/>Mod / Admin: GET .../moderation & DELETE any review<br/>Recomputes cached rating on every change"]
    PER_DB --> LIFECYCLE
```

---

## Core Domain Rules

### Schema Alignment (`0009_flat_reviews` & `rentals_foundation`)

- **Flattened standalone tables:** Migration `0009` dropped the `reviews` superclass and `reviewer_id` column. `property_reviews` and `person_reviews` both link directly to `contracts(id)` via `contract_id` (`ON DELETE RESTRICT`).
- **Derived ownership & target property:**
  - **Reviewer identity:** Derived via `contract_id -> contracts.rental_application_id -> rental_applications.user_id`.
  - **Reviewed apartment:** Derived via `contract_id -> contracts.rental_application_id -> rental_applications.listing_id -> listings.apartment_id`.
- **No `actual_move_in` / `status` / `reply_text` columns:** `actual_move_in` and `actual_move_out` were removed from `contracts` in `rentals_foundation`, and `property_reviews` / `person_reviews` have no moderation `status` or reply columns. Eligibility therefore uses `contracts.status = 'completed'` and planned contract intervals `[planned_start, planned_end)`.

### Eligibility & Anti-Abuse Rules

1. **Completed Contract Gate:** Both property reviews and person reviews require the caller (`actor.userId`) to be the tenant (`rental_applications.user_id`) of a contract with `status = 'completed'`. Contracts in `active`, `cancelled`, or `deleted` status are rejected with `422`.
2. **One Property Review per Contract:** Enforced by `uq_property_reviews_contract` (`UNIQUE (contract_id)`). A duplicate submission returns `409 PROPERTY_REVIEW_ALREADY_EXISTS`.
3. **Co-Living Overlap for Person Reviews:** Person reviews are strictly co-tenant-to-co-tenant. Both the reviewer's `contract_id` and a `completed` contract held by `reviewed_user_id` must target the same `apartment_id` and have overlapping half-open intervals (`c1.planned_start < c2.planned_end AND c2.planned_start < c1.planned_end`).
4. **Anti-Self-Review:** Enforced in application logic (`actor.userId !== dto.reviewed_user_id`, returning `422 SELF_REVIEW_FORBIDDEN`).
5. **One Person Review per Co-Tenant per Contract:** Enforced by `uq_person_reviews_target_contract` (`UNIQUE (reviewed_user_id, contract_id)`). A duplicate submission returns `409 PERSON_REVIEW_ALREADY_EXISTS`.

### Server-Computed Overall Rating & Cached Aggregates

- **Required Sub-Ratings:** All 4 integer sub-ratings (`1..5`) are required on creation. Clients do not submit `rating` directly.
- **Computation:** The server computes `rating` (`NUMERIC(2,1)`, `1.0..5.0`) as the arithmetic mean of the 4 sub-ratings rounded to 1 decimal place (`Math.round((sum / 4) * 10) / 10`). On `PATCH`, any updated sub-ratings are merged with existing values and `rating` is recomputed.
- **Cached Rating Sync (PostgreSQL Triggers):** `AFTER INSERT OR UPDATE OR DELETE` triggers on `property_reviews` and `person_reviews` atomically recalculate `AVG(rating)` (rounded to 2 decimal places, or `NULL` if 0 reviews remain) and sync:
  - `apartments.rating` (resolving `apartment_id` via `contract_id -> rental_applications -> listings`)
  - `profiles.rating_value` (via `reviewed_user_id`)

### Edit, Delete & Moderation Authority

- **Author (`standard`):** May edit (`PATCH`) and delete (`DELETE`) reviews belonging to their own contracts (`tenantUserId === actor.userId`).
- **Moderator / Admin (`moderator`, `admin`):** May browse platform-wide moderation queues (`GET .../moderation`) and hard-delete (`DELETE`) any review. (Every active moderator is permitted; `moderators.can_moderate_reviews` granular gating is deferred.)

---

# 1 · `reviews/internal/property-reviews`

> **Owns:** `property_reviews`

## 1.1 Internal Flow

```mermaid
flowchart TD
    Create["POST /reviews/property-reviews (standard)"] --> Ctx["RentalsFacade.getContractForReview(contract_id)"]
    Ctx --> AuthZ["Assert tenantUserId == caller & status == completed"]
    AuthZ --> Compute["Compute rating = round1(avg(condition, accuracy, cleanliness, noise))"]
    Compute --> Write["PropertyReviewsRepository.createPropertyReview"]
    Write --> Sync["DB Trigger: sync apartments.rating"]
    Sync --> Hydrate["IdentityFacade.getPublicUserSummaries"]
    Hydrate --> Out["201 PropertyReviewResponseDto"]

    PubList["GET /reviews/property-reviews/apartments/:apartmentId (@Public)"] --> CheckApt["PropertiesFacade.verifyApartmentExists"]
    CheckApt --> Keyset["Keyset query on (created_at DESC, review_id DESC)"]
    Keyset --> Hydrate
```

## 1.2 Endpoints

| Method | Path | Auth | Description | Tables / Facades |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/reviews/property-reviews` | Bearer (`standard`) | Submit a property review for an owned `completed` contract (`201 Created`) | `property_reviews`, `RentalsFacade`, `IdentityFacade` |
| `GET` | `/reviews/property-reviews/me` | Bearer (`standard`) | List property reviews authored by the caller (`apartment_id?` filter, keyset pagination) | `property_reviews`, `IdentityFacade` |
| `GET` | `/reviews/property-reviews/apartments/:apartmentId` | Public | List property reviews for an apartment (`404` if apartment missing, keyset pagination) | `property_reviews`, `PropertiesFacade`, `IdentityFacade` |
| `GET` | `/reviews/property-reviews/apartments/:apartmentId/summary` | Public | Get aggregate overall rating, review count, and per-criterion averages for an apartment | `property_reviews`, `PropertiesFacade` |
| `GET` | `/reviews/property-reviews/moderation` | Bearer (`moderator`, `admin`) | Platform-wide moderation queue with filters (`apartment_id`, `reviewer_user_id`, `contract_id`, `min_rating`, `max_rating`) | `property_reviews`, `IdentityFacade` |
| `GET` | `/reviews/property-reviews/:reviewId` | Public | Get single property review details with privacy-safe author summary | `property_reviews`, `IdentityFacade` |
| `PATCH` | `/reviews/property-reviews/:reviewId` | Bearer (`standard`) | Author updates `comment` and/or sub-ratings; recomputes `rating` (DB trigger resyncs `apartments.rating`) | `property_reviews`, `IdentityFacade` |
| `DELETE` | `/reviews/property-reviews/:reviewId` | Bearer (`standard`, `moderator`, `admin`) | Author (contract owner) or `moderator`/`admin` deletes the review (`204 No Content`; DB trigger resyncs `apartments.rating`) | `property_reviews` |

## 1.3 Key Request, Query & Response Details (`property-reviews`)

- **`POST /reviews/property-reviews` (`CreatePropertyReviewDto`):**
  - Body:
    - `contract_id`: numeric ID string (`^[1-9]\d*$`, required)
    - `condition_rating`: integer `1..5` (required)
    - `accuracy_rating`: integer `1..5` (required)
    - `cleanliness_rating`: integer `1..5` (required)
    - `noise_rating`: integer `1..5` (required)
    - `comment`: string (`1..2000` chars after trim, optional)
  - Errors:
    - `404 CONTRACT_NOT_FOUND` if `contract_id` does not exist
    - `403 CONTRACT_ACCESS_DENIED` if caller is not the contract's tenant
    - `422 CONTRACT_NOT_COMPLETED` if `contract.status !== 'completed'`
    - `409 PROPERTY_REVIEW_ALREADY_EXISTS` on duplicate `contract_id` (`uq_property_reviews_contract`)

- **`PATCH /reviews/property-reviews/:reviewId` (`UpdatePropertyReviewDto`):**
  - Body: optional `comment` (`string | null`, `1..2000` when string, `null` to clear), `condition_rating`, `accuracy_rating`, `cleanliness_rating`, `noise_rating` (each integer `1..5`). Refinement requires at least one field.
  - Errors: `404 PROPERTY_REVIEW_NOT_FOUND`, `403 REVIEW_ACCESS_DENIED` (non-author).

- **`GET /reviews/property-reviews/apartments/:apartmentId` & `GET /reviews/property-reviews/me` & `GET /reviews/property-reviews/moderation`:**
  - Keyset pagination: `after_created_at` (ISO-8601 UTC datetime) + `after_review_id` (`^[1-9]\d*$`, paired refinement), `limit` (`1..50`, default `20`).
  - `GET /me` optional filter: `apartment_id` (`^[1-9]\d*$`).
  - `GET /moderation` optional filters: `apartment_id`, `reviewer_user_id`, `contract_id` (`^[1-9]\d*$`), `min_rating`, `max_rating` (`1.0..5.0` with `min_rating <= max_rating`).

- **`PropertyReviewResponseDto`:**
  - `review_id`, `contract_id`, `apartment_id`, `listing_id`, `rating` (`number`, `1.0..5.0`), `comment` (`string | null`), `condition_rating`, `accuracy_rating`, `cleanliness_rating`, `noise_rating`, `author` (`{ user_id, display_name, profile_picture_url } | null`), `created_at`, `updated_at`.

- **`PropertyRatingSummaryResponseDto` (`GET .../apartments/:apartmentId/summary`):**
  - `apartment_id`, `average_rating` (`number | null`), `review_count` (`number`), `averages`: `{ condition: number | null, accuracy: number | null, cleanliness: number | null, noise: number | null }`.

---

# 2 · `reviews/internal/people-reviews`

> **Owns:** `person_reviews`

## 2.1 Internal Flow

```mermaid
flowchart TD
    Create["POST /reviews/people-reviews (standard)"] --> Self{"actor.userId == reviewed_user_id?"}
    Self -->|Yes| ErrSelf["422 SELF_REVIEW_FORBIDDEN"]
    Self -->|No| Ctx["RentalsFacade.getContractForReview(contract_id)"]
    Ctx --> AuthZ["Assert tenantUserId == caller & status == completed"]
    AuthZ --> Overlap["RentalsFacade.hasOverlappingCompletedContract(contract_id, reviewed_user_id)"]
    Overlap -->|false| ErrOv["422 NO_OVERLAPPING_COMPLETED_STAY"]
    Overlap -->|true| Compute["Compute rating = round1(avg(communication, respect, cleanliness, rules_adherence))"]
    Compute --> Write["PeopleReviewsRepository.createPersonReview"]
    Write --> Sync["DB Trigger: sync profiles.rating_value"]
    Sync --> Hydrate["IdentityFacade.getPublicUserSummaries"]
    Hydrate --> Out["201 PersonReviewResponseDto"]
```

## 2.2 Endpoints

| Method | Path | Auth | Description | Tables / Facades |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/reviews/people-reviews` | Bearer (`standard`) | Submit a co-tenant review for an owned `completed` contract with overlapping `completed` stay (`201 Created`) | `person_reviews`, `RentalsFacade`, `IdentityFacade` |
| `GET` | `/reviews/people-reviews/me` | Bearer (`standard`) | List person reviews authored by the caller (`reviewed_user_id?` filter, keyset pagination) | `person_reviews`, `IdentityFacade` |
| `GET` | `/reviews/people-reviews/users/:userId` | Public | List person reviews received by `:userId` (`404` if user missing, keyset pagination) | `person_reviews`, `IdentityFacade` |
| `GET` | `/reviews/people-reviews/users/:userId/summary` | Public | Get aggregate overall rating, review count, and per-criterion averages for a user | `person_reviews`, `IdentityFacade` |
| `GET` | `/reviews/people-reviews/moderation` | Bearer (`moderator`, `admin`) | Platform-wide moderation queue with filters (`reviewed_user_id`, `reviewer_user_id`, `contract_id`, `min_rating`, `max_rating`) | `person_reviews`, `IdentityFacade` |
| `GET` | `/reviews/people-reviews/:reviewId` | Public | Get single person review details with privacy-safe author and reviewed-user summaries | `person_reviews`, `IdentityFacade` |
| `PATCH` | `/reviews/people-reviews/:reviewId` | Bearer (`standard`) | Author updates `comment` and/or sub-ratings; recomputes `rating` (DB trigger resyncs `profiles.rating_value`) | `person_reviews`, `IdentityFacade` |
| `DELETE` | `/reviews/people-reviews/:reviewId` | Bearer (`standard`, `moderator`, `admin`) | Author (contract owner) or `moderator`/`admin` deletes the review (`204 No Content`; DB trigger resyncs `profiles.rating_value`) | `person_reviews` |

## 2.3 Key Request, Query & Response Details (`people-reviews`)

- **`POST /reviews/people-reviews` (`CreatePersonReviewDto`):**
  - Body:
    - `contract_id`: numeric ID string (`^[1-9]\d*$`, required)
    - `reviewed_user_id`: numeric ID string (`^[1-9]\d*$`, required)
    - `communication_rating`: integer `1..5` (required)
    - `respect_rating`: integer `1..5` (required)
    - `cleanliness_rating`: integer `1..5` (required)
    - `rules_adherence_rating`: integer `1..5` (required)
    - `comment`: string (`1..2000` chars after trim, optional)
  - Errors:
    - `422 SELF_REVIEW_FORBIDDEN` if `actor.userId === dto.reviewed_user_id`
    - `404 CONTRACT_NOT_FOUND` if `contract_id` does not exist
    - `403 CONTRACT_ACCESS_DENIED` if caller is not the contract's tenant
    - `422 CONTRACT_NOT_COMPLETED` if `contract.status !== 'completed'`
    - `422 NO_OVERLAPPING_COMPLETED_STAY` if `reviewed_user_id` has no overlapping `completed` contract in the same apartment
    - `409 PERSON_REVIEW_ALREADY_EXISTS` on duplicate `(reviewed_user_id, contract_id)` (`uq_person_reviews_target_contract`)

- **`PATCH /reviews/people-reviews/:reviewId` (`UpdatePersonReviewDto`):**
  - Body: optional `comment` (`string | null`, `1..2000` when string, `null` to clear), `communication_rating`, `respect_rating`, `cleanliness_rating`, `rules_adherence_rating` (each integer `1..5`). Refinement requires at least one field.
  - Errors: `404 PERSON_REVIEW_NOT_FOUND`, `403 REVIEW_ACCESS_DENIED` (non-author).

- **`GET /reviews/people-reviews/users/:userId` & `GET /reviews/people-reviews/me` & `GET /reviews/people-reviews/moderation`:**
  - Keyset pagination: `after_created_at` (ISO-8601 UTC datetime) + `after_review_id` (`^[1-9]\d*$`, paired refinement), `limit` (`1..50`, default `20`).
  - `GET /me` optional filter: `reviewed_user_id` (`^[1-9]\d*$`).
  - `GET /moderation` optional filters: `reviewed_user_id`, `reviewer_user_id`, `contract_id` (`^[1-9]\d*$`), `min_rating`, `max_rating` (`1.0..5.0` with `min_rating <= max_rating`).

- **`PersonReviewResponseDto`:**
  - `review_id`, `contract_id`, `reviewed_user_id`, `apartment_id`, `rating` (`number`, `1.0..5.0`), `comment` (`string | null`), `communication_rating`, `respect_rating`, `cleanliness_rating`, `rules_adherence_rating`, `author` (`{ user_id, display_name, profile_picture_url } | null`), `reviewed_user` (`{ user_id, display_name, profile_picture_url } | null`), `created_at`, `updated_at`.

- **`UserRatingSummaryResponseDto` (`GET .../users/:userId/summary`):**
  - `user_id`, `average_rating` (`number | null`), `review_count` (`number`), `averages`: `{ communication: number | null, respect: number | null, cleanliness: number | null, rules_adherence: number | null }`.

---

# 3 · `reviews.facade.ts` & Cross-Module Contracts

No HTTP endpoints.

- **Provided by `ReviewsFacade` (for `Properties`, `Discovery`, `Admin`):**
  - `getApartmentRatingSummary(apartmentId)` — Returns `{ apartmentId, averageRating, reviewCount, averages }`.
  - `getUserRatingSummary(userId)` — Returns `{ userId, averageRating, reviewCount, averages }`.
- **Consumed by `Reviews` from sibling facades:**
  - `RentalsFacade.getContractForReview(contractId)` — Resolves contract status, `tenantUserId`, and `apartmentId`.
  - `RentalsFacade.hasOverlappingCompletedContract(reviewerContractId, reviewedUserId)` — Verifies co-living overlap on the same `apartment_id` across `completed` contracts.
  - `PropertiesFacade.verifyApartmentExists(apartmentId)`.
  - `IdentityFacade.getPublicUserSummaries(userIds)`.

---

## Key Constraint Cheatsheet

| Field / Scope | Rule | Enforced by |
| :--- | :--- | :--- |
| Property review uniqueness | One `property_reviews` row per `contract_id` | `uq_property_reviews_contract` (`409`) |
| Person review uniqueness | One `person_reviews` row per `(reviewed_user_id, contract_id)` | `uq_person_reviews_target_contract` (`409`) |
| Contract status | Must be `'completed'` for both reviewer and reviewed co-tenant | `PropertyReviewsService`, `PeopleReviewsService`, `RentalsFacade` (`422`) |
| Anti-self-review | `actor.userId !== reviewed_user_id` | `PeopleReviewsService` (`422 SELF_REVIEW_FORBIDDEN`) |
| Sub-ratings | All 4 sub-ratings required on create; integer `1..5` | Zod DTO + DB `chk_property_reviews_*` / `chk_person_reviews_*` |
| Overall `rating` | Server-computed average of 4 sub-ratings (`1.0..5.0`, 1 decimal) | Service layer + DB `chk_*_rating` |
| Contract deletion protection | `contracts` cannot be hard-deleted while reviews exist (`ON DELETE RESTRICT`) | `fk_property_reviews_contract`, `fk_person_reviews_contract` |
| Keyset cursor pairing | `after_created_at` and `after_review_id` must be provided together or both omitted | Zod `.refine(...)` (`400`) |

---

## Protected & Restricted Fields

| Field | Visibility / Rule |
| :--- | :--- |
| `users.email`, `phone_number`, `national_id` | **Never exposed** in any review response (Rule B03); only `{ user_id, display_name, profile_picture_url }` is returned via `IdentityFacade` |
| `apartments.rating`, `profiles.rating_value` | Read-only via HTTP APIs; maintained atomically by PostgreSQL triggers on `property_reviews` and `person_reviews` |
| `contract_id` ownership (`rental_applications.user_id`) | Derived internally; mutations (`POST`, `PATCH`, author `DELETE`) strictly enforce `tenantUserId === actor.userId` |

---

## Pagination

All 6 collection endpoints use **keyset pagination** ordered by `(created_at DESC, review_id DESC)` — never `LIMIT/OFFSET`:

```text
GET /api/v1/reviews/property-reviews/apartments/42?after_created_at=2026-12-17T00:00:00.000Z&after_review_id=108&limit=20
GET /api/v1/reviews/people-reviews/users/15?after_created_at=2026-12-17T00:00:00.000Z&after_review_id=95&limit=20
```

---

## Endpoint Summary

| Sub-module | Route Prefix | Endpoints | Public | Authenticated |
| :--- | :--- | :---: | :---: | :---: |
| `property-reviews` | `/reviews/property-reviews` | 8 | 3 | 5 |
| `people-reviews` | `/reviews/people-reviews` | 8 | 3 | 5 |
| `reviews.facade.ts` & `public/` | *(none — cross-module boundary)* | 0 | — | — |
| **Total** | | **16** | **6** | **10** |

---

## Out of Scope (not in current schema)

- **Review moderation workflow statuses (`pending`, `hidden`) & landlord/user `reply_text`** — excluded from current `property_reviews` / `person_reviews` tables (`0009`).
- **Granular `moderators.can_moderate_reviews` permission guard** — deferred; all active `moderator` and `admin` callers share moderation access.
- **Landlord-to-tenant or tenant-to-landlord `person_reviews`** — `person_reviews` strictly covers co-tenants sharing an `apartment_id` via overlapping `completed` contracts.
