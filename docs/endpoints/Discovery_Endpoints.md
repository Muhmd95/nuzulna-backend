# Nuzulna — Discovery API Reference

> **Base URL:** `/api/v1` (global URI versioning enabled in `main.ts`; Swagger UI at `/api/docs`).  
> **Auth Header:** `Authorization: Bearer <access_token>` (required unless marked **Public**).  
> **Standard Status Codes:** `200` OK · `201` Created · `204` No Content · `400` Bad Request (Zod validation) · `401` Unauthorized · `403` Forbidden · `404` Not Found · `409` Conflict · `422` Unprocessable Entity (business rule violation) · `429` Too Many Requests

---

## Module Structure

```text
src/modules/discovery/
├── discovery.module.ts
└── internal/
    ├── search/       → GET /discovery/search (delegates to PropertiesFacade)
    ├── matching/     → GET /discovery/matching (delegates to IdentityFacade)
    ├── posts/        → /discovery/posts/* (owns housing_wanted_posts)
    └── proposals/    → /discovery/proposals/* & /discovery/posts/*/proposals (owns accommodation_proposals)
```

> **Cross-Module Dependencies:**  
> `DiscoveryModule` is a pure consumer (no `discovery.facade.ts`). `SearchModule` imports `PropertiesModule` (`PropertiesFacade`), `MatchingModule` imports `IdentityModule` (`IdentityFacade`), `PostsModule` imports `IdentityModule` (`IdentityFacade`), and `ProposalsModule` imports `PostsModule` (`PostsService`) and `PropertiesModule` (`PropertiesFacade`).

---

## Discovery Flow Overview

```mermaid
flowchart TD
  Guest["Guest or Authenticated User"] --> PublicBrowse["Public Discovery Browsing"]
  PublicBrowse --> SearchEP["GET /discovery/search"]
  PublicBrowse --> PostsPublicEP["GET /discovery/posts and GET /discovery/posts/:postId"]
  PublicBrowse --> ProposalsPublicEP["GET /discovery/posts/:postId/proposals"]

  ProposalsPublicEP --> ListingLink["Linked published listing summary"]
  ListingLink --> SearchEP

  Guest --> AuthGate{"Authenticated with JWT?"}
  AuthGate -->|No| LoginRedirect["401 Unauthorized - Redirect to Login"]
  AuthGate -->|Yes| RoleCheck{"Role Check"}

  RoleCheck -->|"Any authenticated user"| MatchingEP["GET /discovery/matching"]
  RoleCheck -->|"standard"| PostOwnerFlows["Create, update, status, delete, and /me post reads"]
  RoleCheck -->|"landlord"| ProposalFlows["Submit, list /me, and withdraw proposals"]
```

---

## 1 · `discovery/internal/search` (Public Listing Search)

### Internal Module Flow

```mermaid
flowchart TD
  Req["GET /discovery/search (@Public)"] --> DTO["SearchListingsQueryDto (Zod + paired cursor check)"]
  DTO --> Ctrl["SearchController.searchListings"]
  Ctrl --> Svc["SearchService.searchListings"]
  Svc --> Repo["SearchRepository.searchPublicListingsKeyset"]
  Repo --> Facade["PropertiesFacade.searchPublicListingsKeyset"]
  Facade --> Props["ListingsService -> ListingsRepository (listings, apartments, rooms, apartment_photos, apartment_amenities)"]
  Props --> Map["SearchService.toSearchListingResponse"]
  Map --> Res["SearchListingsResponseDto (items + next_cursor + has_more)"]
```

- **Auth:** `@Public()` — open to unauthenticated guests and any signed-in role. Moved from `Properties` (`ListingsController`'s former `GET /listings`).
- **Scope Rule:** Always filters strictly to `listing_status = 'published'` AND `published_at IS NOT NULL`.
- **Module Boundary:** `SearchRepository` does not query `Properties` tables directly via `PrismaService`; all persistence reads go through `PropertiesFacade.searchPublicListingsKeyset(...)`.

### Endpoints

| Method | Path | Auth | Description | Tables / Facade |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/discovery/search` | Public | Filter and keyset-paginate published listings with apartment/room summaries | `PropertiesFacade` (`listings`, `apartments`, `rooms`, `apartment_photos`, `apartment_amenities`) |

### Query Parameters (`GET /discovery/search`)

- **Location & Mode:**
  - `city` (string, `1..100`, trimmed, case-insensitive)
  - `neighborhood` (string, `1..100`, trimmed, case-insensitive)
  - `rental_mode` (`whole` | `rooms`)
  - `payment_frequency` (`monthly` | `quarterly` | `annually`)
- **Pricing & Specs:**
  - `min_rent`, `max_rent` (number `0..99999999.99`; refinement enforces `min_rent <= max_rent`)
  - `furnished` (boolean string `'true' | 'false'`; checks `apartments.furnished` for `whole`, `rooms.furnished` for `rooms`, or either when `rental_mode` is omitted)
  - `has_private_bathroom` (boolean string `'true' | 'false'`; implies `rental_mode = 'rooms'` and matches `rooms.has_private_bathroom`)
  - `min_bedrooms`, `min_bathrooms` (integer `0..50`)
  - `amenity_ids` (comma-separated or repeated positive numeric ID strings, `1..20` unique IDs; apartment must include **all** specified amenities)
  - `q` (string, `1..150`, trimmed; case-insensitive substring across `listings.title`, `listings.description`, `apartments.city`, `apartments.neighborhood`)
- **Keyset Cursor:**
  - `after_published_at` (ISO-8601 UTC datetime), `after_id` (positive numeric ID string `^[1-9]\d*$`), `limit` (`1..50`, default `20`).
  - Paired refinement: `after_published_at` and `after_id` must be provided together or both omitted.

### Response (`200 OK`)

Returns `{ items, next_cursor, has_more }`:
- Each item exposes `listing_id`, `apartment_id`, `room_number`, `title`, `rental_mode`, `description`, `rent`, `deposit`, `payment_frequency`, `rules`, `listing_status`, `published_at`, `paused_at`, `created_at`, `updated_at`, `apartment` (`apartment_id`, `neighborhood`, `city`, `floor_number`, `total_area_m2`, `bedroom_count`, `bathroom_count`, `furnished`, `rating`, ordered `photos`), and `room` (`apartment_id`, `room_number`, `capacity`, `area_m2`, `has_private_bathroom`, `furnished`, `description`, `created_at`, `updated_at`, or `null` for `whole` listings).
- `next_cursor`: `{ after_published_at, after_id } | null`, plus `has_more` (`boolean`).

---

## 2 · `discovery/internal/matching` (People & Housemate Matching)

### Internal Module Flow

```mermaid
flowchart TD
  Req["GET /discovery/matching (JWT Bearer)"] --> DTO["MatchPeopleQueryDto (Zod filters + paired cursor)"]
  DTO --> Ctrl["MatchingController.matchPeople"]
  Ctrl --> Svc["MatchingService.matchPeople"]
  Svc --> Parallel["Parallel calls via MatchingRepository -> IdentityFacade"]
  Parallel --> Caller["getProfileForMatching(callerUserId)"]
  Parallel --> Page["findPublicPeopleKeyset(callerUserId, filters)"]
  Caller --> Score["MatchingService.computeCompatibility"]
  Page --> Score
  Score --> Map["MatchingService.toMatchPersonResponse"]
  Map --> Res["MatchPeopleResponseDto (items + next_cursor + has_more)"]
```

- **Auth:** `@ApiBearerAuth('JWT-auth')` — any authenticated active user (no `@Roles` restriction). Moved/evolved from `Identity` (`UsersController`'s former `GET /users/housemates`).
- **Candidate Pool:** Excludes the caller (`user_id != caller`), requires `users.account_status = 'active'` and `profiles.is_public = true`. Omitting `open_to_housemates` searches across all active public profiles; passing `open_to_housemates=true` restricts to housemate seekers.
- **Module Boundary:** `MatchingRepository` delegates persistence to `IdentityFacade` (`getProfileForMatching` and `findPublicPeopleKeyset`).

### Endpoints

| Method | Path | Auth | Description | Tables / Facade |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/discovery/matching` | Authenticated (any active user) | Search public user profiles and compute compatibility scores | `IdentityFacade` (`users`, `profiles`, `profile_languages`) |

### Query Parameters (`GET /discovery/matching`)

- `open_to_housemates`, `ok_with_smoking`, `ok_with_pets`, `ok_with_guests`, `ok_with_late_hours` (optional boolean strings `'true' | 'false'`)
- `language` (`english` | `arabic`)
- `location`, `workplace` (string, `1..150`, trimmed)
- `q` (string, `1..150`, trimmed; case-insensitive substring across `display_name`, `location`, `workplace`, `about`)
- `after_created_at` (ISO-8601 UTC datetime), `after_user_id` (`^[1-9]\d*$`), `limit` (`1..50`, default `20`; paired cursor refinement).

### Compatibility Scoring & Response (`200 OK`)

- **Deterministic Compatibility (`MatchingService.computeCompatibility`):**
  1. Living preference booleans (`ok_with_smoking`, `ok_with_pets`, `ok_with_guests`, `ok_with_late_hours`) when non-null on both caller and candidate.
  2. Shared entries in `profile_languages` (`'language'`).
  3. Overlapping normalized `location` (`'location'`) and `workplace` (`'workplace'`).
  4. Shared primitive keys in `profiles.preferences` JSONB (`'preferences.<key>'`).
  - If the caller has no profile or `comparableCount === 0`, returns `compatibility_score: null` and `matched_preferences: []`. Otherwise `compatibility_score = Math.round((matchedCount / comparableCount) * 100)`.
- **Response `{ items, next_cursor, has_more }`:**
  - Each item exposes `user_id`, `display_name`, `first_name`, `second_name`, `about`, `location`, `is_public`, `profile_picture_url`, `open_to_housemates`, `ok_with_smoking`, `ok_with_pets`, `ok_with_guests`, `ok_with_late_hours`, `workplace`, `rating_value`, `profile_languages`, `compatibility_score`, `matched_preferences`, `created_at`, `updated_at`.
  - `next_cursor`: `{ after_created_at, after_user_id } | null`, plus `has_more` (`boolean`).

---

## 3 · `discovery/internal/posts` (Housing Wanted Posts)

### Internal Module Flow

```mermaid
flowchart TD
  PublicReq["GET /discovery/posts and GET /discovery/posts/:postId (@Public)"] --> SvcRead["PostsService (status forced to open)"]
  OwnerReq["POST, PATCH, DELETE, GET /me and /me/:postId (@Roles standard)"] --> SvcWrite["PostsService (ownership + editability + state rules)"]

  SvcWrite --> Repo["PostsRepository (Prisma: housing_wanted_posts)"]
  SvcRead --> Repo
  Repo --> Enrich["IdentityFacade.getPublicUserSummaries (author enrichment)"]
  Enrich --> Res["PostResponseDto / ListPostsResponseDto"]

  ProposalsMod["ProposalsService"] -->|"Internal export"| Access["PostsService.getPostAccessInfoForProposals(postId)"]
  Access --> Repo
```

- **Owned Table:** `housing_wanted_posts` (`status` enum `housing_post_status`: `'open' | 'fulfilled' | 'expired'`).
- **Role Rules:** Public discovery reads (`GET /discovery/posts`, `GET /discovery/posts/:postId`) require no JWT and only expose `open` posts. Creating, updating, transitioning status, deleting, and `/me` reads require `@Roles('standard')` plus post ownership (`post.author_user_id === caller`).
- **Author Enrichment:** Batch-loads `author` summary (`user_id`, `display_name`, `profile_picture_url`, `rating_value`) via `IdentityFacade.getPublicUserSummaries`.
- **Internal Export:** `PostsModule` exports `PostsService` so `ProposalsService` can validate post existence, `open` status, and author ownership without bypassing module boundaries.

### Endpoints

| Method | Path | Auth / Roles | Description | Tables |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/discovery/posts` | `standard` | Create a new housing wanted post (starts `open`) | `housing_wanted_posts`, `IdentityFacade` |
| `GET` | `/discovery/posts` | Public | Search & keyset-paginate `open` posts | `housing_wanted_posts`, `IdentityFacade` |
| `GET` | `/discovery/posts/me` | `standard` | List caller's own posts across all statuses | `housing_wanted_posts`, `IdentityFacade` |
| `GET` | `/discovery/posts/me/:postId` | `standard` | Get one of caller's own posts (any status) | `housing_wanted_posts`, `IdentityFacade` |
| `GET` | `/discovery/posts/:postId` | Public | Get public details of an `open` post | `housing_wanted_posts`, `IdentityFacade` |
| `PATCH` | `/discovery/posts/:postId` | `standard` | Update own `open` post fields | `housing_wanted_posts`, `IdentityFacade` |
| `PATCH` | `/discovery/posts/:postId/status` | `standard` | Transition own post status (`open <-> expired`, `open -> fulfilled`) | `housing_wanted_posts`, `IdentityFacade` |
| `DELETE` | `/discovery/posts/:postId` | `standard` | Delete own post (cascades `accommodation_proposals`) | `housing_wanted_posts` |

### Key Request Details (`Posts`)

- **`POST /discovery/posts` (`CreatePostDto`):**
  - Required: `title` (`1..200`), `city` (`1..100`), `desired_rental_mode` (`whole` | `rooms`), `budget_max` (`0..99999999.99`), `desired_start` (`ISO-8601 UTC datetime`).
  - Optional (omit if unset): `neighborhood` (`1..100`), `budget_min` (`0..99999999.99`; must satisfy `budget_min <= budget_max`), `desired_end` (`ISO-8601 UTC datetime`; must satisfy `desired_start < desired_end`), `body` (`1..5000`), `expires_at` (`ISO-8601 UTC datetime`).
- **`GET /discovery/posts` (`ListOpenPostsQueryDto`):**
  - Filters: `city`, `neighborhood`, `desired_rental_mode`, `min_budget` (`budget_max >= min_budget`), `max_budget` (`budget_max <= max_budget`), `desired_start_from` (`ISO-8601 UTC datetime`, `desired_start >= timestamp`), `q` (`title`, `body`, `city`, `neighborhood`), paired cursor `(after_created_at, after_id)`, `limit` (`1..50`, default `20`).
- **`GET /discovery/posts/me` (`ListMyPostsQueryDto`):**
  - Filters: optional `status` (`open` | `fulfilled` | `expired`), paired cursor `(after_created_at, after_id)`, `limit` (`1..50`, default `20`).
- **`PATCH /discovery/posts/:postId` (`UpdatePostDto`):**
  - Requires at least one field (`.strict()`). Nullable fields (`neighborhood`, `budget_min`, `desired_end`, `body`, `expires_at`) accept `null` to clear. Only allowed when current `status === 'open'` (`422 POST_NOT_EDITABLE` otherwise). Re-validates merged `budget_min <= budget_max` and `desired_start < desired_end` against existing DB row values (`400` / `422`).
- **`PATCH /discovery/posts/:postId/status` (`UpdatePostStatusDto`):**
  - Body: `{ status: 'open' | 'fulfilled' | 'expired' }`. Rejects same-status (`422 INVALID_POST_STATUS_TRANSITION`) and transitions out of `fulfilled` (`422 POST_FULFILLED_TERMINAL`).
- **`DELETE /discovery/posts/:postId`:** Returns `204 No Content`.

---

## 4 · `discovery/internal/proposals` (Landlord Proposals on Posts)

### Internal Module Flow

```mermaid
flowchart TD
  CreateReq["POST /discovery/proposals (@Roles landlord)"] --> CheckPost["PostsService.getPostAccessInfoForProposals (exists + status open)"]
  CheckPost --> CheckListing["PropertiesFacade.getListing (exists + status published)"]
  CheckListing --> CheckOwner["PropertiesFacade.verifyLandlordOwnsApartment"]
  CheckOwner --> RepoWrite["ProposalsRepository.createProposal (uq_accommodation_proposals_active_post_listing)"]

  PublicList["GET /discovery/posts/:postId/proposals (@Public)"] --> CheckPublicPost["PostsService (exists + status open)"]
  CheckPublicPost --> RepoPublic["ProposalsRepository (status = submitted)"]

  OwnerList["GET /discovery/posts/me/:postId/proposals (@Roles standard)"] --> CheckAuthor["PostsService (exists + post.authorId === caller)"]
  CheckAuthor --> RepoOwner["ProposalsRepository (all statuses unless filtered)"]

  RepoWrite --> Enrich["PropertiesFacade.getPublicListingsByIds"]
  RepoPublic --> Enrich
  RepoOwner --> Enrich
  Enrich --> Res["ProposalResponseDto / ListProposalsResponseDto"]
```

- **Owned Table:** `accommodation_proposals` (`status` enum `proposal_status`: `'submitted' | 'withdrawn'`).
- **Role & Visibility Split:**
  - **Public (`@Public()`):** `GET /discovery/posts/:postId/proposals` lets guests and signed-in users inspect `submitted` proposals on an `open` post and jump directly to each linked `listing` summary.
  - **Post Owner (`@Roles('standard')`):** `GET /discovery/posts/me/:postId/proposals` lets the post author inspect all proposals (`submitted` and `withdrawn`, across any post status).
  - **Landlord (`@Roles('landlord')`):** Creates proposals for published listings they own, lists their own proposals via `/me`, and withdraws `submitted` proposals.
- **Re-proposal After Withdrawal:** Partial unique index `uq_accommodation_proposals_active_post_listing` enforces uniqueness on `(post_id, listing_id) WHERE status <> 'withdrawn'`, so withdrawing a proposal allows the landlord to submit a new proposal for the same `(post_id, listing_id)` later.

### Endpoints

| Method | Path | Auth / Roles | Description | Tables / Facades |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/discovery/proposals` | `landlord` | Submit a proposal linking a landlord's published listing to an `open` post | `accommodation_proposals`, `PostsService`, `PropertiesFacade` |
| `GET` | `/discovery/proposals/me` | `landlord` | List caller landlord's own proposals (optional `status`, `post_id` filters) | `accommodation_proposals`, `PropertiesFacade` |
| `GET` | `/discovery/posts/me/:postId/proposals` | `standard` | List all proposals on caller's own post (any post status) | `accommodation_proposals`, `PostsService`, `PropertiesFacade` |
| `GET` | `/discovery/posts/:postId/proposals` | Public | List `submitted` proposals with linked listing summaries for an `open` post | `accommodation_proposals`, `PostsService`, `PropertiesFacade` |
| `PATCH` | `/discovery/proposals/:proposalId/withdraw` | `landlord` | Withdraw caller landlord's own `submitted` proposal | `accommodation_proposals`, `PropertiesFacade` |

### Key Request & Response Details (`Proposals`)

- **`POST /discovery/proposals` (`CreateProposalDto`):**
  - Body: `post_id` (`^[1-9]\d*$`), `listing_id` (`^[1-9]\d*$`), `message?` (string `1..3000`, optional). `proposed_rent` in responses is sourced live from `listing.rent`.
  - Business Checks:
    - Post missing -> `404 POST_NOT_FOUND`; post not `open` -> `422 POST_NOT_OPEN`.
    - Listing missing -> `404 LISTING_NOT_FOUND`; listing not `published` -> `422 LISTING_NOT_PUBLISHED`.
    - Landlord does not own listing's apartment -> `403 LISTING_ACCESS_DENIED`.
    - Active duplicate `(post_id, listing_id)` -> `409 PROPOSAL_ALREADY_EXISTS`.
- **`GET /discovery/proposals/me` (`ListMyProposalsQueryDto`):**
  - Optional filters: `status` (`submitted` | `withdrawn`), `post_id` (`^[1-9]\d*$`), paired cursor `(after_created_at, after_id)`, `limit` (`1..50`, default `20`).
- **`GET /discovery/posts/me/:postId/proposals` (`ListPostProposalsQueryDto`):**
  - Optional filters: `status` (`submitted` | `withdrawn`), paired cursor `(after_created_at, after_id)`, `limit` (`1..50`, default `20`). Non-owner gets `403 POST_ACCESS_DENIED`.
- **`GET /discovery/posts/:postId/proposals` (`ListPublicPostProposalsQueryDto`):**
  - Only `open` posts (`404 POST_NOT_FOUND` otherwise); always filters `status = 'submitted'`; paired cursor `(after_created_at, after_id)`, `limit` (`1..50`, default `20`).
- **`PATCH /discovery/proposals/:proposalId/withdraw`:**
  - Requires `proposal.landlord_id === caller` (`403 PROPOSAL_ACCESS_DENIED` otherwise) and `status === 'submitted'` (`422 PROPOSAL_ALREADY_WITHDRAWN` otherwise).
- **`ProposalResponseDto`:**
  - `proposal_id`, `post_id`, `landlord_id`, `listing_id`, `proposed_rent`, `message`, `status`, `created_at`, `updated_at`, and `listing`: `{ listing_id, apartment_id, room_number, title, rental_mode, rent, deposit, payment_frequency, listing_status, city, neighborhood } | null`.

---

## Status Machines

### `housing_wanted_posts.status` (`housing_post_status`)

```text
               PATCH .../status { status: "expired" }
  ┌──────┐ ─────────────────────────────────────────────▶ ┌─────────┐
  │ open │                                                │ expired │
  └──────┘ ◀───────────────────────────────────────────── └─────────┘
     │         PATCH .../status { status: "open" }
     │
     │ PATCH .../status { status: "fulfilled" }
     ▼
┌───────────┐
│ fulfilled │  (terminal — rejects further transitions)
└───────────┘
```

### `accommodation_proposals.status` (`proposal_status`)

```text
  ┌───────────┐   PATCH .../proposals/:proposalId/withdraw   ┌───────────┐
  │ submitted │ ───────────────────────────────────────────▶ │ withdrawn │ (terminal; allows re-proposing)
  └───────────┘                                              └───────────┘
```

---

## Key Constraint Cheatsheet

| Field / Scope | Rule | Enforced by |
| :--- | :--- | :--- |
| Public search listings | `listing_status = 'published'` AND `published_at IS NOT NULL` | `PropertiesFacade` / `ListingsRepository` |
| Public matching candidates | `account_status = 'active'` AND `is_public = true` AND `user_id != caller` | `IdentityFacade` / `UsersRepository` |
| Search rent & post budget ranges | `min_rent <= max_rent`, `min_budget <= max_budget`, `(budget_min IS NULL OR budget_min >= 0) AND budget_max >= 0 AND (budget_min IS NULL OR budget_min <= budget_max)` | Zod DTO + `PostsService` + DB `chk_housing_wanted_posts_budget` |
| Post desired date range | `desired_end IS NULL OR desired_start < desired_end` | Zod DTO + `PostsService` + DB `chk_housing_wanted_posts_dates` |
| Post editability | `PATCH /discovery/posts/:postId` allowed only while `status = 'open'` | `PostsService` (`422 POST_NOT_EDITABLE`) |
| Post terminal state | `fulfilled` posts cannot transition to `open` or `expired` | `PostsService` (`422 POST_FULFILLED_TERMINAL`) |
| Proposal rent | `proposed_rent` sourced live from `listing.rent` (`>= 0`, `chk_listings_rent`) | `ProposalsService` + `PropertiesFacade` |
| Proposal prerequisites | Post must be `open`; listing must be `published` and owned by caller landlord | `ProposalsService` (`PostsService`, `PropertiesFacade`) |
| Active proposal uniqueness | At most one non-withdrawn proposal per `(post_id, listing_id)` | DB partial index `uq_accommodation_proposals_active_post_listing` (`409 PROPOSAL_ALREADY_EXISTS`) |
| Keyset cursor pairing | `after_published_at`+`after_id` or `after_created_at`+`after_id`/`after_user_id` must be paired | Zod `.refine(...)` (`400`) |

---

## Protected & Restricted Fields

| Field | Visibility / Rule |
| :--- | :--- |
| Author & candidate `email`, `phone_number`, `national_id` | Never returned in `GET /discovery/matching` or `GET /discovery/posts*` author summaries |
| Listing owner `business_phone`, `street_address`, `latitude`, `longitude` | Never exposed in `GET /discovery/search` or `ProposalResponseDto.listing` |
| Non-open posts (`fulfilled`, `expired`) | Hidden from `@Public()` `/discovery/posts` & `/discovery/posts/:postId`; accessible only to the owner via `/discovery/posts/me*` |
| `withdrawn` proposals | Hidden from `@Public()` `GET /discovery/posts/:postId/proposals`; visible to the post owner on `/discovery/posts/me/:postId/proposals` and to the submitting landlord on `/discovery/proposals/me` |

---

## Pagination

All 7 collection endpoints use **keyset pagination** (no `LIMIT/OFFSET`):

- **Search (`GET /discovery/search`):** Ordered by `(published_at DESC, id DESC)`. Pass `next_cursor` as:
  ```text
  ?limit=20&after_published_at=2026-12-12T10:00:00.000Z&after_id=42
  ```
- **Matching (`GET /discovery/matching`):** Ordered by `(created_at DESC, user_id DESC)`. Pass `next_cursor` as:
  ```text
  ?limit=20&after_created_at=2026-12-12T10:00:00.000Z&after_user_id=108
  ```
- **Posts & Proposals (`GET /discovery/posts`, `/discovery/posts/me`, `/discovery/proposals/me`, `/discovery/posts/me/:postId/proposals`, `/discovery/posts/:postId/proposals`):** Ordered by `(created_at DESC, id DESC)`. Pass `next_cursor` as:
  ```text
  ?limit=20&after_created_at=2026-12-12T10:00:00.000Z&after_id=15
  ```

---

## Endpoint Summary

| Sub-module | Route Prefix(es) | Endpoints | Public | Authenticated |
| :--- | :--- | :---: | :---: | :---: |
| `search` | `/discovery/search` | 1 | 1 | 0 |
| `matching` | `/discovery/matching` | 1 | 0 | 1 |
| `posts` | `/discovery/posts` | 8 | 2 | 6 |
| `proposals` | `/discovery/proposals`, `/discovery/posts/.../proposals` | 5 | 1 | 4 |
| **Total** | | **15** | **4** | **11** |

---

## Out of Scope (deferred or separate modules)

- **Rental availability / contract overlap date filtering** (`RentalsFacade` / `check_in` & `check_out` exclusion on `GET /discovery/search`) — deferred until the `rentals` module exposes its facade.
- **Campus / university proximity search** (`NEAR` / `campus_buildings` distance filtering & sorting) — out of scope in the current Discovery schema & endpoints.
- **Apartment, Room, Amenity & Listing CRUD / Moderation** → owned by **Properties** (`Properties_Endpoints.md`).
- **User registration, auth & profile editing** → owned by **Identity**.
