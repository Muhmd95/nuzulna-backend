# Nuzulna — Properties API Reference

## Base URL

```text
/api/v1
```

## Auth Header

All endpoints except explicitly `Public` ones require:

```text
Authorization: Bearer <access_token>
```

Authenticated callers must pass the `Identity` account status guard (`account_status = 'active'`, which requires `national_id IS NOT NULL`) and any role/ownership/moderator permission checks listed per endpoint.

## Standard Status Codes

| Code | Meaning |
| --- | --- |
| 200 | OK |
| 201 | Created |
| 204 | No Content |
| 400 | Bad Request (Zod validation failure) |
| 401 | Unauthorized (missing / expired token) |
| 403 | Forbidden (insufficient role, non-owner, or missing moderator `can_*` flag) |
| 404 | Not Found (missing resource, or non-published listing hidden from public caller) |
| 409 | Conflict (duplicate key, open verification already exists, active duplicate listing, or `ON DELETE RESTRICT` conflict) |
| 422 | Unprocessable Entity (business rule / state-machine violation — e.g. publishing without a `'passed'` verification, `room_number` mismatch, or deleting room with active listing) |
| 429 | Too Many Requests (rate-limited) |

---

## Module Structure

All endpoints in this document belong to the **Properties** module and are handled by its internal sub-modules:

```text
Properties Module
├── internal/inventory      ← Apartments, photos, private rooms, amenities catalog & links (23 routes)
├── internal/verification   ← Verification requests, moderator dispatch, inspection reports (12 routes)
├── internal/listings       ← Published/paused/archived listings (whole or rooms mode) (8 routes)
├── internal/tours          ← 360° virtual tours & room panorama assets (5 routes)
└── properties.facade.ts    ← Public cross-module contract for Rentals, Discovery, Reviews, Admin (no HTTP endpoints)
```

> **Controller Status:** All four sub-module controllers (`InventoryController`, `VerificationController`, `ListingsController`, `ToursController`) are implemented and live under `/api/v1` (with `/admin/amenities*` served by `Admin` via `PropertiesFacade`). Public catalog search (`GET /discovery/search`) lives in [Discovery_Endpoints.md](./Discovery_Endpoints.md).

---

## Properties Flow Overview

```mermaid
flowchart TD
    Start([Active Landlord]) --> APT["POST /apartments<br/>Create apartment inventory"]
    APT --> DETAILS["Add media & structure:<br/>POST /apartments/:id/photos (multipart)<br/>POST /apartments/:id/rooms<br/>PUT /apartments/:id/amenities"]
    DETAILS --> VREQ["POST /apartments/:id/verification-requests<br/>status = pending"]
    VREQ --> MODQ["Moderator: GET /moderation/verification-requests"]
    MODQ --> ASSIGN["Moderator: POST /moderation/verification-requests/:requestId/assign<br/>OperationsFacade → staff_assignments (concern = verification)<br/>status → assigned"]
    MODQ -->|"Pre-inspection rejection"| REJECT_PRE["Moderator: POST /staff/verification-requests/:requestId/reject<br/>status → cancelled (cancel_reason set)<br/>NO row added to apartment_verifications"]
    ASSIGN --> INSPECT{Inspection outcome?}

    INSPECT -->|"Rejected / failed"| REJECT_POST["Staff / Mod: POST /staff/verification-requests/:requestId/reject<br/>status → cancelled (cancel_reason set)<br/>NO row added to apartment_verifications"]
    REJECT_PRE --> FIX["Landlord fixes apartment, rooms,<br/>photos, or amenities"]
    REJECT_POST --> FIX
    FIX --> VREQ
    INSPECT -->|"Passed"| VERIFY["Staff / Mod: POST /staff/verification-requests/:requestId/verify<br/>Insert apartment_verifications (PK = request_id, result = passed)<br/>status → completed"]
    VERIFY --> ELIGIBLE([Apartment verified for publication])

    ELIGIBLE --> PUB["POST /listings<br/>rental_mode = whole | rooms<br/>listing_status = published"]
    PUB --> LIVE([Listing live in catalog & Discovery])

    LIVE -->|Temporary hide| PAUSE["PATCH /listings/:listingId/status<br/>listing_status → paused"]
    PAUSE -->|Re-publish if verified| LIVE
    LIVE -->|Retire / contracts exist| ARCHIVE["PATCH /listings/:listingId/status<br/>listing_status → archived"]
    PAUSE -->|Retire| ARCHIVE
```

---

## Properties Domain Flows & Schema Alignment

> **Schema alignment (`0002`, `0008`, `0010`):**
> - **Rooms normalization (`0010`):** `rooms.rent` was dropped in migration `0010`. Commercial pricing (`rent`, `deposit`, `payment_frequency`) lives exclusively on `listings`. `rooms.capacity` is fixed at `1` (`chk_rooms_capacity`) — private bedrooms only; shared rooms are out of scope.
> - **Verification split (`0008`) & rejection rule:** Verification is split into `verification_requests` (request lifecycle + `assignment_id` FK to `staff_assignments`) and `apartment_verifications` (verified inspection record, `PK = request_id`, `verification_date` & `result` `NOT NULL`). **If a verification request is rejected (either pre-inspection by a moderator or after inspection), no record is inserted into `apartment_verifications`** — the rejection is recorded solely on `verification_requests` (`status = 'cancelled'`, `cancelled_at`, `cancel_reason`, since `verification_request_status` in `0008` defines `pending | assigned | completed | cancelled`; if you want a distinct `'rejected'` enum value later, add it in a new migration). Only passed verifications insert a row into `apartment_verifications` (`result = 'passed'`).
> - **Listing statuses (`0002`):** `listing_status` only models publicly addressable states (`published`, `paused`, `archived`). There is no `draft` or `under_verification` row in `listings` — the verification gate (Rule B06) is enforced before `POST /listings` (or resuming from `paused`).
> - **Virtual tours (`20261217220000_apartment_virtual_tours`):** `apartment_tours` and `apartment_tour_assets` store 360° room panorama graphs (draft/published) uploaded directly via Cloudinary multipart endpoints (`POST /apartments/:apartmentId/tour/panoramas`).
> - **Campus proximity (`NEAR`):** Removed from scope (`universities` and `campuses` were dropped in `20261220001500`).

### Verification request, rejection & cancellation flow

`verification_requests` coordinates between the landlord, moderator/admin (`@Roles('moderator', 'admin')`; granular `can_*` guard enforcement is pending backlog), and assigned field staff through `Operations`. Only a passing verification writes to `apartment_verifications`; rejected or cancelled requests never add a row to `apartment_verifications`.

```mermaid
flowchart TD
    L([Landlord]) --> REQ["POST /apartments/:apartmentId/verification-requests<br/>status = pending, assignment_id = NULL"]
    REQ -->|"Landlord withdraws"| CANCEL1["POST /verification-requests/:requestId/cancel<br/>status → cancelled, cancelled_at stamped<br/>NO apartment_verifications row"]
    REQ -->|"Moderator rejects"| REJECT1["POST /staff/verification-requests/:requestId/reject<br/>status → cancelled, cancel_reason stamped<br/>NO apartment_verifications row"]
    REQ -->|"Moderator dispatches"| DISPATCH["POST /moderation/verification-requests/:requestId/assign<br/>Creates staff_assignments via OperationsFacade<br/>status → assigned, assignment_id NOT NULL"]
    DISPATCH -->|"Landlord / Mod cancels"| CANCEL2["POST /verification-requests/:requestId/cancel<br/>status → cancelled + cancel linked assignment<br/>NO apartment_verifications row"]
    DISPATCH -->|"Rejected on inspection"| REJECT2["POST /staff/verification-requests/:requestId/reject<br/>status → cancelled, cancel_reason stamped + close assignment<br/>NO apartment_verifications row"]
    DISPATCH -->|"Passed inspection"| PASS["POST /staff/verification-requests/:requestId/verify<br/>Writes apartment_verifications (PK = request_id, result = passed)<br/>status → completed + completes staff_assignments"]
    PASS --> OK([Eligible for POST /listings])
    REJECT1 --> RETRY([Landlord fixes inventory & submits new request])
    REJECT2 --> RETRY
```

### Deletion vs. archiving (`ON DELETE RESTRICT` on contracts)

Physical deletion (`DELETE /apartments/:apartmentId`, `DELETE /apartments/:apartmentId/rooms/:roomNumber`, `DELETE /listings/:listingId`) cascades downward through `Properties` (`apartment_photos`, `rooms`, `apartment_amenities`, `verification_requests`, `apartment_verifications`, `listings`) and non-contracted `rental_applications`. However, `contracts.rental_application_id` enforces `ON DELETE RESTRICT` (`0004`), so PostgreSQL rejects deleting any listing, room, or apartment that has historical contracts.

```mermaid
flowchart TD
    OWNER([Owner / Admin]) --> DEL["DELETE /listings/:listingId<br/>(or DELETE /apartments/:id or room)"]
    DEL --> CHECK{Any contracts<br/>linked via<br/>rental_applications?}
    CHECK -->|No| HARD["Physical delete succeeds (204)<br/>Owned child rows cascade"]
    CHECK -->|Yes| BLOCKED["409 Conflict<br/>Blocked by fk_contracts_rental_application (ON DELETE RESTRICT)"]
    BLOCKED --> ARCHIVE["PATCH /listings/:listingId/status<br/>listing_status = archived (preserves contract & review history)"]
```

---

# 1 · `properties/internal/inventory`

> **Owns:** `apartments`, `apartment_photos`, `rooms`, `amenities`, `apartment_amenities`

## 1.1 Apartments

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/apartments` | Bearer (landlord) | Create an apartment for the authenticated landlord (`landlords.landlord_id`). Body: `{ neighborhood, city, street_address, latitude, longitude, floor_number, total_area_m2, bedroom_count?, bathroom_count?, furnished? }`. `rating` starts `NULL` | `apartments`, `landlords` (check) |
| `GET` | `/me/apartments` | Bearer (landlord) | List the authenticated landlord's own apartments. Filters: `city`, `neighborhood`, `furnished`. Keyset pagination on `(created_at, id)` | `apartments` |
| `GET` | `/apartments` | Bearer (staff/mod/admin) | Platform-wide paginated apartment directory for operational inspection and oversight. Filters: `landlord_id`, `city`, `neighborhood`, `furnished`, `created_at` range. Keyset on `(created_at, id)` | `apartments` |
| `GET` | `/apartments/:apartmentId` | Bearer (owner/staff/mod/admin) | Full apartment record with nested `photos`, `rooms`, and `amenities` | `apartments`, `apartment_photos`, `rooms`, `apartment_amenities`, `amenities` |
| `PATCH` | `/apartments/:apartmentId` | Bearer (owner/admin) | Partial update of physical and address fields (`neighborhood`, `city`, `street_address`, `latitude`, `longitude`, `floor_number`, `total_area_m2`, `bedroom_count`, `bathroom_count`, `furnished`). **Never updates `landlord_id` or `rating`** | `apartments` |
| `DELETE` | `/apartments/:apartmentId` | Bearer (owner/admin) | Hard delete apartment (cascades photos, virtual tours, rooms, amenity links, verification history, listings, and best-effort deletes Cloudinary photo/tour assets). **Blocked (`409 Conflict`)** if any listing has `contracts` (`ON DELETE RESTRICT`); archive listings instead | `apartments` + owned rows |

> **Capacity & verification integrity:** Structural edits (such as reducing `bedroom_count` below existing `rooms` or modifying address/furnishing on a verified apartment) must not silently invalidate existing commitments (`listings` / `contracts`) or bypass re-verification policy.

## 1.2 Apartment Photos

Binary image bytes are never stored in PostgreSQL; images are uploaded via `multipart/form-data` (`CloudinaryService`, converted to WebP) and `apartment_photos` stores the CDN `photo_url` plus the Cloudinary `public_id` for cleanup (`profiles.profile_picture_url` / `profile_picture_public_id` precedent).

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/apartments/:apartmentId/photos` | Bearer (owner/staff/mod/admin) | List photos for an apartment ordered by `(display_order ASC, id ASC)` | `apartment_photos` |
| `POST` | `/apartments/:apartmentId/photos` | Bearer (owner) | Upload 1–10 images (`multipart/form-data`, `files` field, optional `caption`, `display_order`) to Cloudinary and persist `photo_url`, `public_id`, and `display_order >= 0` | `apartment_photos` |
| `PATCH` | `/apartments/:apartmentId/photos/reorder` | Bearer (owner/admin) | Bulk-update `display_order` for photos of the apartment. Body: `{ items: [{ photo_id, display_order }] }` | `apartment_photos` |
| `PATCH` | `/apartments/:apartmentId/photos/:photoId` | Bearer (owner/admin) | Update `caption` or `display_order` (`>= 0`) of a single photo | `apartment_photos` |
| `DELETE` | `/apartments/:apartmentId/photos/:photoId` | Bearer (owner/admin) | Remove a photo record from `apartment_photos` and best-effort delete its Cloudinary asset (`public_id`) | `apartment_photos` |

## 1.3 Private Rooms

`rooms` is a weak entity of `apartments` identified by the composite PK `(apartment_id, room_number)`. `capacity` is always `1` (`chk_rooms_capacity`) and `rent` lives on `listings` (`0010`).

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/apartments/:apartmentId/rooms` | Bearer (owner/staff/mod/admin) | List private rooms of an apartment ordered by `room_number ASC` | `rooms` |
| `GET` | `/apartments/:apartmentId/rooms/:roomNumber` | Bearer (owner/staff/mod/admin) | Fetch a single room by composite key `(apartment_id, room_number)` | `rooms` |
| `POST` | `/apartments/:apartmentId/rooms` | Bearer (owner) | Add a private room (`capacity = 1`). Body: `{ room_number, area_m2?, has_private_bathroom?, furnished?, description? }`. `409` on duplicate `(apartment_id, room_number)` | `rooms` |
| `PATCH` | `/apartments/:apartmentId/rooms/:roomNumber` | Bearer (owner/admin) | Partial update of `area_m2`, `has_private_bathroom`, `furnished`, `description`. **`capacity` cannot be changed from `1`** | `rooms` |
| `DELETE` | `/apartments/:apartmentId/rooms/:roomNumber` | Bearer (owner/admin) | Delete room by `(apartment_id, room_number)`. Blocked (`422`) if an active (`published`/`paused`) listing targets this room, or (`409`) if `contracts` exist (`ON DELETE RESTRICT`) | `rooms`, `listings` (check/cascade) |

## 1.4 Amenities Catalog (Public / Admin)

`amenities` is shared reference data (`uq_amenities_name`). Apartment links use `ON DELETE RESTRICT`, so catalog items in use cannot be deleted.

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/amenities` | Public | List / search catalog amenities by `name` or `category` | `amenities` |
| `GET` | `/amenities/:amenityId` | Public | Get single catalog amenity (`id`, `name`, `category`) | `amenities` |
| `POST` | `/admin/amenities` | Bearer (admin) | Create catalog amenity. Body: `{ name, category? }`. `409` on duplicate `name` | `amenities` |
| `PATCH` | `/admin/amenities/:amenityId` | Bearer (admin) | Update `name` or `category`. `409` on duplicate `name` | `amenities` |
| `DELETE` | `/admin/amenities/:amenityId` | Bearer (admin) | Remove catalog amenity. Blocked (`409 Conflict`) while `apartment_amenities` rows still reference it (`ON DELETE RESTRICT`) | `amenities`, `apartment_amenities` (check) |

## 1.5 Apartment Amenities

`apartment_amenities` is a pure M:N link table (`(apartment_id, amenity_id)`, `quantity >= 1`) with no timestamps.

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/apartments/:apartmentId/amenities` | Bearer (owner/staff/mod/admin) | List amenities linked to an apartment with `quantity`, `name`, and `category` | `apartment_amenities`, `amenities` |
| `PUT` | `/apartments/:apartmentId/amenities` | Bearer (owner/admin) | Replace the apartment's full amenity set. Body: `{ items: [{ amenity_id, quantity }] }` (`quantity >= 1`) | `apartment_amenities`, `amenities` (check) |
| `PUT` | `/apartments/:apartmentId/amenities/:amenityId` | Bearer (owner/admin) | Attach or update a single amenity on the apartment (`UPSERT` on `(apartment_id, amenity_id)`). Body: `{ quantity }` (`>= 1`) | `apartment_amenities`, `amenities` (check) |
| `PATCH` | `/apartments/:apartmentId/amenities/:amenityId` | Bearer (owner/admin) | Update `quantity` (`>= 1`) of an existing amenity link on the apartment (`404` if not attached). Body: `{ quantity }` | `apartment_amenities` |
| `DELETE` | `/apartments/:apartmentId/amenities/:amenityId` | Bearer (owner/admin) | Remove an amenity link from the apartment | `apartment_amenities` |

---

# 2 · `properties/internal/verification`

> **Owns:** `verification_requests`, `apartment_verifications` (`0008_verification_split`)

## 2.1 Landlord Verification Requests

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/apartments/:apartmentId/verification-requests` | Bearer (owner) | Submit a physical inspection request (`status = 'pending'`, `assignment_id = NULL`). Body: `{ requested_date?, notes? }`. `409` if an open (`pending`/`assigned`) request already exists for this apartment | `verification_requests`, `apartments` (check) |
| `GET` | `/apartments/:apartmentId/verification-requests` | Bearer (owner/mod/admin) | List verification requests for an apartment (newest first), including `cancel_reason` for cancelled/rejected requests and linked `apartment_verifications` if completed | `verification_requests`, `apartment_verifications` |
| `GET` | `/verification-requests/:requestId` | Bearer (owner) | Get single verification request, `assignment_id` reference, rejection/cancel reason (if any), and attached `apartment_verifications` record when passed | `verification_requests`, `apartment_verifications` |
| `POST` | `/verification-requests/:requestId/cancel` | Bearer (owner/mod/admin) | Withdraw/cancel an open request (`status IN ('pending', 'assigned')`). Body: `{ cancel_reason? }`. Sets `status = 'cancelled'`, `cancelled_at = now()`; cancels linked `staff_assignments` via `OperationsFacade` if assigned. **Adds no row to `apartment_verifications`.** `422` if already `completed`/`cancelled` | `verification_requests` |

## 2.2 Moderation Queue & Staff Dispatch

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/moderation/verification-requests` | Bearer (mod / admin) | Supervisory queue of verification requests across apartments. Filters: `status` (`pending`, `assigned`, `completed`, `cancelled`), `apartment_id`, `created_at` range. Keyset on `(created_at, id)` | `verification_requests`, `apartments`, `apartment_verifications` |
| `POST` | `/moderation/verification-requests/:requestId/assign` | Bearer (mod / admin) | Dispatch field staff. Body: `{ staff_id, scheduled_start?, scheduled_end?, due_at?, priority?, notes? }`. Atomically creates `staff_assignments` (`concern_code = 'verification'`) inside PostgreSQL, attaches `assignment_id`, sets `status = 'assigned'`. `422` if request not `pending` | `verification_requests`, `staff_assignments` |
| `GET` | `/staff/verification-requests` | Bearer (staff) | List verification requests linked to the calling staff member's assignments (resolved via `OperationsFacade`). Filters: `status` | `verification_requests`, `apartments` |
| `GET` | `/staff/verification-requests/:requestId` | Bearer (assigned staff) | Get single verification request for staff inspection (`assignment_id`, notes, rejection/cancel reason, and attached `apartment_verifications` if passed; staff ownership validated via `OperationsFacade`) | `verification_requests`, `apartment_verifications` |

## 2.3 Verification Decisions & Records

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/staff/verification-requests/:requestId/verify` | Bearer (assigned staff / mod / admin) | Approve/pass verification and create the `apartment_verifications` record (`PK = request_id`). Requires `status = 'assigned'` (and active assignment ownership when called by staff). Body: `{ findings?, verification_date? }`. Atomically inserts `apartment_verifications` with `result = 'passed'`, sets `verification_requests.status = 'completed'`, and completes the `staff_assignments` work order via PostgreSQL lifecycle function. `409` if already verified | `apartment_verifications`, `verification_requests`, `staff_assignments` |
| `POST` | `/staff/verification-requests/:requestId/reject` | Bearer (assigned staff / mod / admin) | Reject a verification request (`status IN ('pending', 'assigned')`). Body: `{ reason }`. **Inserts NO row into `apartment_verifications`.** Sets `verification_requests.status = 'cancelled'`, `cancelled_at = now()`, `cancel_reason = reason`, and closes/cancels any linked `staff_assignments`. `422` if already `completed` or `cancelled` | `verification_requests`, `staff_assignments` |
| `GET` | `/apartments/:apartmentId/verifications` | Bearer (owner/staff/mod/admin) | List `apartment_verifications` records for an apartment ordered by `verification_date DESC` (contains only passed/verified records; rejected requests appear in `/verification-requests`) | `apartment_verifications`, `verification_requests` |
| `GET` | `/apartments/:apartmentId/verifications/latest` | Bearer (owner/staff/mod/admin) | Return the most recent `apartment_verifications` record (`result = 'passed'`, `verification_date`, `findings`) used to gate listing publication (`404` if never verified) | `apartment_verifications`, `verification_requests` |

---

# 3 · `properties/internal/listings`

> **Owns:** `listings`

## 3.1 Landlord Listing Management

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `POST` | `/listings` | Bearer (landlord) | Create and publish a listing (`listing_status = 'published'`). Body: `{ apartment_id, rental_mode, room_number?, title, description, rent, deposit, payment_frequency?, rules? }`. **Requires a passed `apartment_verifications` record (`result = 'passed'`, `422` if unverified)**; validates `whole` vs `rooms` (`chk_listings_room_mode` & `fk_listings_room`); blocks duplicate non-archived listing for the same apartment/room (`409`) | `listings`, `apartments`, `rooms` (check), `verification_requests` + `apartment_verifications` (check) |
| `GET` | `/me/listings` | Bearer (landlord) | List the authenticated landlord's listings across all statuses (`published`, `paused`, `archived`). Filters: `listing_status`, `rental_mode`, `apartment_id`. Keyset on `(created_at, id)` | `listings`, `apartments` |
| `GET` | `/apartments/:apartmentId/listings` | Public | List **published** listings for a specific apartment (`listing_status = 'published'`). Landlords use `GET /me/listings` and moderators/admins use `GET /moderation/listings` for non-published statuses | `listings` |
| `PATCH` | `/listings/:listingId` | Bearer (owner/admin) | Partial update of mutable commercial/descriptive fields (`title`, `description`, `rent`, `deposit`, `payment_frequency`, `rules`). **`apartment_id`, `room_number`, and `rental_mode` are immutable.** Existing `contracts` keep their agreed snapshot (Rule B02) | `listings` |
| `PATCH` | `/listings/:listingId/status` | Bearer (owner/mod/admin) | Transition `listing_status` (`published` ↔ `paused` → `archived`). Body: `{ listing_status }`. Resuming `paused → published` re-checks that a passed `apartment_verifications` record exists (`result = 'passed'`) and clears `paused_at`; `paused` stamps `paused_at = now()`; `archived` is terminal (`422` to reopen) | `listings`, `verification_requests` + `apartment_verifications` (check on resume) |
| `DELETE` | `/listings/:listingId` | Bearer (owner/admin) | Hard delete listing if no `contracts` exist via `rental_applications`. **Blocked (`409 Conflict`)** when contracts exist (`ON DELETE RESTRICT`) — use `listing_status = 'archived'` instead | `listings` |

## 3.2 Public Listing Detail *(Catalog search moved to `Discovery`)*

> Public multi-filter listing catalog search moved to `GET /discovery/search` ([Discovery_Endpoints.md](./Discovery_Endpoints.md)).

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/listings/:listingId` | Public | Detailed listing view for a **published** listing (`listing_status = 'published'`, `404` otherwise) with apartment specs, ordered `apartment_photos`, `amenities`, and `rooms` details (if `rental_mode = 'rooms'`). Never exposes private landlord contact info (Rule B03) | `listings`, `apartments`, `rooms`, `apartment_photos`, `apartment_amenities`, `amenities` |

## 3.3 Moderation Queue

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/moderation/listings` | Bearer (mod / admin) | Platform-wide listing list across all statuses (`published`, `paused`, `archived`). Filters: `listing_status`, `rental_mode`, `apartment_id`, `landlord_id`, `created_at` range. Keyset on `(created_at, id)` | `listings`, `apartments` |

---

# 3.4 · `internal/tours` — 360° Virtual Tours

| Method | Path | Auth | Description | Tables |
| --- | --- | --- | --- | --- |
| `GET` | `/apartments/:apartmentId/tour` | Public | Fetch the **published** 360° virtual tour graph for an apartment (`404` if none published) | `apartment_tours`, `apartment_tour_assets` |
| `GET` | `/landlord/apartments/:apartmentId/tour` | Bearer (landlord owner / admin) | Fetch the draft or published virtual tour for editing | `apartment_tours`, `apartment_tour_assets` |
| `PUT` | `/apartments/:apartmentId/tour` | Bearer (landlord owner / admin) | Save draft or publish the virtual tour node/hotspot graph | `apartment_tours`, `apartment_tour_assets` |
| `POST` | `/apartments/:apartmentId/tour/panoramas` | Bearer (landlord owner / admin) | Upload a 2:1 equirectangular 360° room panorama (`file`) and optional `thumbnail` + `node_id` via multipart upload (`@ThrottleUpload()`, Cloudinary) | `apartment_tour_assets` |
| `DELETE` | `/apartments/:apartmentId/tour/panoramas/:nodeId` | Bearer (landlord owner / admin) | Delete an uploaded panorama asset and clean up its tour links (`204`) | `apartment_tour_assets`, `apartment_tours` |

---

# 4 · `properties.facade.ts` & `public/`

No HTTP endpoints. Provides the cross-module boundary consumed by `Rentals`, `Discovery`, `Reviews`, and `Admin` (`src/modules/properties/properties.facade.ts`):

- `getListing(listingId)` — Returns public listing summary (`PublicListingSummary`)
- `getListingViewingDetails(listingId)` / `getListingViewingDetailsByIds(listingIds)` — Property address and landlord references for `Rentals` viewings
- `getListingForRental(listingId)` — Pricing, `rental_mode`, and status snapshot for `Rentals` applications/contracts
- `searchPublicListingsKeyset(input)` / `getPublicListingsByIds(listingIds)` — Public catalog lookup for `Discovery` search & proposals
- `verifyLandlordOwnsApartment(landlordId, apartmentId)` / `verifyApartmentExists(apartmentId)` — Ownership & existence checks
- `createAmenity(actor, dto)` / `updateAmenity(actor, amenityId, dto)` / `deleteAmenity(actor, amenityId)` — Delegated from `Admin` (`ManagementController`)

*(Properties strictly depends only on `Identity` and `Operations`; it must never import `Rentals`. `apartments.rating` is updated automatically by PostgreSQL trigger `trg_property_reviews_sync_apartment_rating`, not through `PropertiesFacade`.)*

---

# Verification & Listing Status Machines

## Verification Request State Machine (`verification_requests.status`)

```text
pending (default, assignment_id IS NULL)
   │
   ├── POST /verification-requests/:requestId/cancel ──► cancelled (withdrawn; NO apartment_verifications row)
   ├── POST /staff/verification-requests/:requestId/reject ──► cancelled (rejected pre-inspection; cancel_reason set; NO apartment_verifications row)
   │
   ▼  POST /moderation/verification-requests/:requestId/assign (OperationsFacade)
assigned (assignment_id NOT NULL)
   │
   ├── POST /verification-requests/:requestId/cancel ──► cancelled (cancels assignment; NO apartment_verifications row)
   ├── POST /staff/verification-requests/:requestId/reject ──► cancelled (rejected on inspection; cancel_reason set; closes assignment; NO apartment_verifications row)
   │
   ▼  POST /staff/verification-requests/:requestId/verify (inserts apartment_verifications with result = 'passed')
completed (apartment_verifications row exists)
```

## Listing Status Machine (`listings.listing_status`)

```text
[Apartment has passed record in apartment_verifications]
   │
   ▼  POST /listings
published (default, published_at set, paused_at = NULL) ◄────┐
   │                                                          │
   ├── PATCH /listings/:listingId/status (paused) ──► paused ─┘ (resume: re-checks passed verification)
   │                                                    │
   └── PATCH /listings/:listingId/status (archived) ────┴──► archived (terminal; used when contracts block DELETE)
```

---

# Key Constraint Cheatsheet

| Field | Rule | Enforced by |
| --- | --- | --- |
| `apartments.latitude`, `longitude` | `latitude ∈ [-90, 90]`, `longitude ∈ [-180, 180]` | `chk_apartments_coordinates` |
| `apartments.total_area_m2` | `> 0` | `chk_apartments_area` |
| `apartments.bedroom_count`, `bathroom_count` | `>= 0` | `chk_apartments_bedrooms`, `chk_apartments_bathrooms` |
| `apartments.rating` | `NULL` or `0.00`–`5.00` | `chk_apartments_rating` |
| `apartment_photos.display_order` | `>= 0` | `chk_apartment_photos_order` |
| `rooms.(apartment_id, room_number)` | Composite PK; `room_number > 0`; `capacity = 1`; `area_m2 > 0` | `pk_rooms`, `chk_rooms_number`, `chk_rooms_capacity`, `chk_rooms_area` |
| `amenities.name` | Unique; cannot delete while linked to apartments | `uq_amenities_name`, `fk_apartment_amenities_amenity` (`ON DELETE RESTRICT`) |
| `apartment_amenities.quantity` | `>= 1` | `chk_apartment_amenities_quantity` |
| `verification_requests.assignment_id` | Unique when non-null; required when `status = 'assigned'` | `uq_verification_requests_assignment`, `chk_verification_requests_assigned` |
| `verification_requests.cancelled_at` | Required when `status = 'cancelled'` | `chk_verification_requests_cancelled` |
| `apartment_verifications.request_id` | PK (`1:1` with `verification_requests`); `verification_date` & `result` required; created **only** when verified (never on rejection) | `pk_apartment_verifications`, `NOT NULL`, service layer |
| `listings.rent`, `deposit` | `>= 0` | `chk_listings_rent`, `chk_listings_deposit` |
| `listings.(rental_mode, room_number)` | `'whole'` ⇒ `room_number IS NULL`; `'rooms'` ⇒ `room_number IS NOT NULL` + valid room | `chk_listings_room_mode`, `fk_listings_room` |
| `contracts.rental_application_id` | Blocks deleting apartments, rooms, or listings with contracts | `ON DELETE RESTRICT` (`0004`) |

---

# Protected & Restricted Fields

| Field | Visibility / Rule |
| --- | --- |
| `apartments.rating` | Read-only via HTTP; updated solely by PostgreSQL trigger `trg_property_reviews_sync_apartment_rating` (`20261217031500`) |
| `users.national_id`, `phone_number`, `email`, `landlords.business_phone` | **Never exposed** on public listing endpoints (`GET /discovery/search`, `GET /listings/:listingId`) — Rule B03 (staff mediation) |
| `verification_requests.notes`, `cancel_reason`, `apartment_verifications.findings` | Owner, assigned staff, moderator, and admin only; omitted from public listing responses |
| `verification_requests.assignment_id` | Operational reference visible to assigned staff, moderators, and admins |
| `listings.apartment_id`, `room_number`, `rental_mode` | Immutable after listing creation |

---

# Pagination

All list endpoints use **keyset pagination** on `(created_at, id)` (while public catalog search lives at `GET /discovery/search` on `(published_at, id)`) — never `LIMIT/OFFSET`:

```text
GET /discovery/search?after_published_at=2026-11-20T12:00:00Z&after_id=420&limit=20
GET /me/apartments?after_created_at=2026-11-20T12:00:00Z&after_id=105&limit=20
```

---

# Endpoint Summary

| # | Internal Sub-module | Prefix(es) | Endpoints | Auth |
| --- | --- | --- | ---:| --- |
| 1 | `inventory` | `/apartments/*`, `/me/apartments`, `/amenities/*` | 23 | Mixed (2 public) |
| 2 | `verification` | `/apartments/:id/verification*`, `/verification-requests/*`, `/moderation/verification-requests*`, `/staff/verification-requests/*` | 12 | All authed |
| 3 | `listings` | `/listings/*`, `/me/listings`, `/apartments/:id/listings`, `/moderation/listings` | 8 | Mixed (2 public) |
| 4 | `tours` | `/apartments/:id/tour`, `/landlord/apartments/:id/tour`, `/apartments/:id/tour/panoramas*` | 5 | Mixed (1 public) |
| 5 | `properties.facade.ts` & `public/` | *(none — cross-module boundary)* | 0 | — |
| | **Total** | | **48** | |

*(The 3 `/admin/amenities*` catalog mutation routes are served by `Admin` and delegated to `PropertiesFacade`; see [Admin_Endpoints.md](./Admin_Endpoints.md).)*

---

# Out of Scope (separate modules)

The following belong to other business domain modules and are intentionally excluded from `Properties`:

- **Discovery** (`discovery/internal/search`, `matching`, `posts`, `proposals`) — Multi-criteria listing search, housemate preference matching, housing-wanted posts, and accommodation proposals ([Discovery_Endpoints.md](./Discovery_Endpoints.md))
- **Rentals** (`rentals/internal/applications`, `contracts`, `extensions`, `viewings`) — `rental_applications`, `contracts`, `extension_requests`, `viewing_requests`, `viewing_appointments`, and availability overlap queries ([Rentals_Endpoints.md](./Rentals_Endpoints.md))
- **Operations** (`operations/internal/*`) — `staff_assignments` lifecycle (`accept`, `decline`, `start`, `complete`, `no-show`, `cancel`) and staff working schedules ([Operations_Design.md](./Operations_Design.md))
- **Admin** (`admin/internal/management`, `dashboard`) — `POST/PATCH/DELETE /api/v1/admin/amenities` (delegated via `PropertiesFacade`), user/staff/moderator/admin management, and reports ([Admin_Endpoints.md](./Admin_Endpoints.md))
- **Reviews** (`reviews/internal/*`) — `property_reviews` and `person_reviews`; cached `apartments.rating` is synced by PostgreSQL trigger ([Reviews_Endpoints.md](./Reviews_Endpoints.md))
- **Identity** (`identity/internal/*`) — User registration, JWT & Google OAuth, sessions, profiles, and role subtypes ([Identity_Endpoints.md](./Identity_Endpoints.md))
