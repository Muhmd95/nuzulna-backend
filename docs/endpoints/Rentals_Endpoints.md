# Nuzulna — Rentals API Reference

## Base URL

```text
/api/v1
```

## Auth Header

All endpoints except explicitly `Public` ones require:

```text
Authorization: Bearer <access_token>
```

Authenticated callers must pass the `Identity` account status guard (`account_status = 'active'`, which requires `national_id IS NOT NULL`) and any role or ownership checks listed per endpoint.

## Standard Status Codes

| Code | Meaning                                                                                                                        |
| ---- | ------------------------------------------------------------------------------------------------------------------------------ |
| 200  | OK                                                                                                                             |
| 201  | Created                                                                                                                        |
| 204  | No Content                                                                                                                     |
| 400  | Bad Request (Zod validation failure)                                                                                           |
| 401  | Unauthorized (missing / expired token)                                                                                         |
| 403  | Forbidden (insufficient role or non-owner)                                                                                     |
| 404  | Not Found (missing resource)                                                                                                   |
| 409  | Conflict (duplicate open request, listing unavailable for window, invalid state transition, or availability exclusion `23P01`) |
| 422  | Unprocessable Entity (business rule / state-machine violation — e.g. invalid date range or unverified/non-published listing)   |
| 429  | Too Many Requests (rate-limited)                                                                                               |

---

## Module Structure

All endpoints in this document belong to the **Rentals** module and are handled by its internal sub-modules:

```text
Rentals Module
├── internal/contracts      ← Availability checks, active contracts, lifecycle transitions, immutable audit events
├── internal/applications   ← Rental applications, two-sided approval, atomic contract creation
├── internal/extensions     ← Lease extension requests, two-sided approval, atomic planned_end updates
├── internal/viewings       ← Property viewing requests, staff scheduling, appointment outcomes
└── rentals.facade.ts       ← Public cross-module contract for Discovery and Reviews (no HTTP endpoints)
```

> **Controller Status:** All four sub-module controllers (`ContractsController`, `RentalApplicationsController`, `ExtensionsController`, `ViewingsController`) are live under `/api/v1/rentals`. Viewing requests and appointments are housed inside `Rentals` so application lifecycle transitions (`withdraw`, `landlordRefuse`, `staffApprove`, `staffRefuse`) atomically cancel open viewing requests and linked staff assignments in the same PostgreSQL transaction.

---

## Rentals Flow Overview

```mermaid
flowchart TD
    PUB([Published Listing]) --> AVAIL["GET /rentals/listings/:listingId/availability<br/>Public half-open [start, end) check"]
    AVAIL --> APP["POST /rentals/applications<br/>status = pending"]

    APP -->|"Optional while pending/landlord_approved"| VREQ["POST /rentals/applications/:applicationId/viewing<br/>status = pending"]
    VREQ --> VL["Landlord: POST /rentals/landlord/viewings/:requestId/approve<br/>status → landlord_approved"]
    VL --> VMOD["Mod: POST /rentals/moderation/viewings/:requestId/assign<br/>concern_code = viewing"]
    VMOD --> VSCHED["Staff: POST /rentals/staff/viewings/:requestId/schedule<br/>status → approved + viewing_appointments row"]
    VSCHED --> VOUT["Staff: POST /rentals/staff/viewings/:requestId/outcome<br/>completed | no_show | cancelled"]

    APP -->|"Landlord decision"| LDEC{Landlord?}
    LDEC -->|Refuse| LREF["POST /rentals/landlord/applications/:applicationId/refuse<br/>status → refused (cancels open viewings)"]
    LDEC -->|Approve| LAPP["POST /rentals/landlord/applications/:applicationId/approve<br/>status → landlord_approved"]

    LAPP --> MOD["Mod: POST /rentals/moderation/applications/:applicationId/assign<br/>OperationsFacade → staff_assignments (concern_code = application)"]
    MOD --> SDEC{Staff / Mod / Admin?}
    SDEC -->|Refuse| SREF["POST /rentals/staff/applications/:applicationId/refuse<br/>status → refused (cancels open viewings & assignment)"]
    SDEC -->|Approve| SAPP["POST /rentals/staff/applications/:applicationId/approve<br/>Atomically creates active contract + contract_events<br/>(cancels open viewings, completes assignment)"]

    SAPP --> ACTIVE([Active Contract])
    ACTIVE --> EXT["POST /rentals/contracts/:contractId/extensions<br/>Two-sided approval → updates planned_end"]
    ACTIVE --> COMP["POST /rentals/contracts/:contractId/complete<br/>status → completed (refuses open extensions)"]
    ACTIVE --> CANC["POST /rentals/contracts/:contractId/cancel<br/>status → cancelled (refuses open extensions)"]
```

---

## Core Domain Rules

### Two-Sided Approval Workflow

Applications, lease extensions, and viewing requests all follow a two-sided approval gate before reaching final confirmation:

1. **Tenant / Applicant (`standard`)** submits a request (`status = 'pending'`).
2. **Landlord (`landlord`)** reviews and either approves (`pending -> landlord_approved`) or refuses (`pending -> refused`).
3. **Moderator / Admin (`moderator`, `admin`)** views the `landlord_approved` queue and dispatches an active office staff member via `OperationsFacade` (`concern_code` = `'application'`, `'extension'`, or `'viewing'`).
4. **Assigned Staff / Moderator / Admin (`staff`, `moderator`, `admin`)** performs final verification/scheduling and either approves/schedules (`landlord_approved -> approved`) or refuses (`landlord_approved -> refused`).
   - On **application** final approval, `contracts` (`status = 'active'`) and `contract_events` (`created`, `confirmed`) are created atomically, any open viewing request is cancelled, and the staff assignment is completed.
   - On **extension** final approval, `contracts.planned_end` is updated atomically, `extension_approved` is logged in `contract_events`, and the staff assignment is completed.

### Rule B01 — Availability & Whole-vs-Room Mutual Exclusion

- **Half-open intervals `[start, end)`:** Back-to-back leases where `contract_a.planned_end = contract_b.planned_start` are allowed and do not overlap.
- **Active contracts only:** Only contracts with `status = 'active'` block availability. `completed`, `cancelled`, and `deleted` contracts never block future bookings.
- **Apartment-level mutual exclusion:**
  - An active `'whole'`-apartment contract blocks **all** listings in that apartment (both `'whole'` and every `'rooms'` listing).
  - An active `'rooms'` contract blocks the `'whole'` listing of that apartment and the **same** `room_number`, while distinct rooms (`room_number != target`) remain independently available.
- **Database enforcement:** Both `is_listing_available` / `get_unavailable_listing_ids` and the `trg_contracts_enforce_availability` trigger enforce Rule B01 in PostgreSQL (trigger raises SQLSTATE `23P01` on overlapping `INSERT` or `planned_end` `UPDATE`).
- **Extension exclusion (`excludeContractId`):** Extension availability checks exclude the contract being extended so the tenant's own active window does not conflict with itself.

### Open-Request Uniqueness & Atomic Viewing Cleanup

- Partial unique indexes allow only **one open request** per scope while permitting new requests after refusal, withdrawal, or cancellation:
  - `uq_rental_applications_open_user_listing`: `(user_id, listing_id)` where `status IN ('pending', 'landlord_approved')`
  - `uq_extension_requests_open_contract`: `(contract_id)` where `status IN ('pending', 'landlord_approved')`
  - `uq_viewing_requests_open_application`: `(rental_application_id)` where `status IN ('pending', 'landlord_approved', 'approved')`
- Whenever a rental application is withdrawn (`withdrawApplication`), refused (`landlordRefuse`, `staffRefuse`), or finalized into a contract (`staffApprove`), any open viewing request on that application is cancelled atomically in the same transaction alongside its linked `staff_assignments` and `viewing_appointments` (`outcome = 'cancelled'`).

---

# 1 · `rentals/internal/contracts`

> **Owns:** `contracts`, `contract_events`

## 1.1 Availability & Contract Queries

| Method | Path                                        | Auth                                                           | Description                                                                                                                                                                                             | Tables                                           |
| ------ | ------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `GET`  | `/rentals/listings/:listingId/availability` | Public                                                         | Check whether a listing is available for a half-open `[start, end)` window. Query: `{ start, end }` (ISO-8601 UTC, `end > start`). Returns `{ listing_id, is_available }`                               | `contracts`, `listings` (via `PropertiesFacade`) |
| `GET`  | `/rentals/contracts/me`                     | Bearer (`standard`, `landlord`)                                | List contracts where caller is tenant or property landlord. Query: `{ status? (active\|completed\|cancelled), after_created_at?, after_id?, limit? (1–100, default 25) }`. Keyset on `(created_at, id)` | `contracts`, `rental_applications`               |
| `GET`  | `/rentals/contracts`                        | Bearer (`staff`, `moderator`, `admin`)                         | Operational contract list across the platform. Query: `{ status?, apartment_id?, listing_id?, tenant_user_id?, after_created_at?, after_id?, limit? }`. Keyset on `(created_at, id)`                    | `contracts`, `rental_applications`               |
| `GET`  | `/rentals/contracts/:contractId`            | Bearer (`standard`, `landlord`, `staff`, `moderator`, `admin`) | Full contract details including `contract_terms`, privacy-safe `tenant` summary, and `listing` summary (ownership-scoped for `standard` and `landlord`)                                                 | `contracts`, `rental_applications`               |
| `GET`  | `/rentals/contracts/:contractId/events`     | Bearer (`standard`, `landlord`, `staff`, `moderator`, `admin`) | List immutable contract audit events newest first. Query: `{ after_event_time?, after_event_id?, limit? }`. Keyset on `(event_time, id)`                                                                | `contract_events`, `contracts`                   |

## 1.2 Contract Lifecycle Mutations

| Method   | Path                                      | Auth                                   | Description                                                                                                                                                                                                         | Tables                                               |
| -------- | ----------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `POST`   | `/rentals/contracts/:contractId/complete` | Bearer (`staff`, `moderator`, `admin`) | Transition an `active` contract to `completed`, log `completed` in `contract_events`, and atomically refuse any open (`pending` / `landlord_approved`) extension requests. Body: `{ note? }`. `409` if not `active` | `contracts`, `contract_events`, `extension_requests` |
| `POST`   | `/rentals/contracts/:contractId/cancel`   | Bearer (`staff`, `moderator`, `admin`) | Transition an `active` contract to `cancelled`, log `cancelled` in `contract_events`, and atomically refuse any open extension requests. Body: `{ note }` (required, 1–2000 chars). `409` if not `active`           | `contracts`, `contract_events`, `extension_requests` |
| `DELETE` | `/rentals/contracts/:contractId`          | Bearer (`admin`)                       | Soft-delete a `completed` or `cancelled` contract (`status = 'deleted'`, preserves review FKs). Returns `204 No Content`. `409` if `active` or already `deleted`                                                    | `contracts`                                          |

---

# 2 · `rentals/internal/applications`

> **Owns:** `rental_applications`

## 2.1 Applicant Endpoints (`standard`)

| Method | Path                                            | Auth                                                           | Description                                                                                                                                                                                                                                                                  | Tables                                    |
| ------ | ----------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `POST` | `/rentals/applications`                         | Bearer (`standard`)                                            | Submit a rental application (`201 Created`) for a published listing after pre-flight Rule B01 availability check. Body: `{ listing_id, requested_start, requested_end, note? }` (`requested_end > requested_start`). `409` if unavailable or open application already exists | `rental_applications`                     |
| `GET`  | `/rentals/applications/me`                      | Bearer (`standard`)                                            | List caller's rental applications. Query: `{ status?, after_created_at?, after_id?, limit? }`. Keyset on `(created_at, id)`                                                                                                                                                  | `rental_applications`                     |
| `GET`  | `/rentals/applications/:applicationId`          | Bearer (`standard`, `landlord`, `staff`, `moderator`, `admin`) | Get single rental application (scoped to applicant, property landlord, assigned staff, moderator, or admin). Includes privacy-safe `applicant`, `listing`, and `contract` summary if approved                                                                                | `rental_applications`, `contracts`        |
| `POST` | `/rentals/applications/:applicationId/withdraw` | Bearer (`standard`)                                            | Withdraw own `pending` or `landlord_approved` application (`status -> withdrawn`). Body: `{ note? }`. Atomically cancels any linked staff assignment and open viewing request                                                                                                | `rental_applications`, `viewing_requests` |

## 2.2 Landlord Decision Endpoints (`landlord`)

| Method | Path                                                    | Auth                | Description                                                                                                                                                                | Tables                                    |
| ------ | ------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `GET`  | `/rentals/landlord/applications`                        | Bearer (`landlord`) | List incoming applications on owned listings with privacy-safe applicant summaries. Query: `{ status?, apartment_id?, listing_id?, after_created_at?, after_id?, limit? }` | `rental_applications`                     |
| `POST` | `/rentals/landlord/applications/:applicationId/approve` | Bearer (`landlord`) | Landlord approves a `pending` application (`pending -> landlord_approved`). Body: `{ note? }`                                                                              | `rental_applications`                     |
| `POST` | `/rentals/landlord/applications/:applicationId/refuse`  | Bearer (`landlord`) | Landlord refuses a `pending` application (`pending -> refused`). Body: `{ note? }`. Atomically cancels any open viewing request                                            | `rental_applications`, `viewing_requests` |

## 2.3 Moderation & Staff Finalization Endpoints

| Method | Path                                                     | Auth                                   | Description                                                                                                                                                                                                                                                                                                                                                      | Tables                                                                    |
| ------ | -------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `GET`  | `/rentals/moderation/applications`                       | Bearer (`moderator`, `admin`)          | Moderation queue of `landlord_approved` applications. Query: `{ status? (landlord_approved), unassigned? (true\|false), listing_id?, created_from?, created_to?, after_created_at?, after_id?, limit? }`                                                                                                                                                         | `rental_applications`                                                     |
| `POST` | `/rentals/moderation/applications/:applicationId/assign` | Bearer (`moderator`, `admin`)          | Dispatch active office staff (`concern_code = 'application'`) for a `landlord_approved` unassigned application. Body: `{ staff_id, priority? (low\|normal\|high\|urgent), due_at?, notes? }`. `409` if not `landlord_approved` or already assigned                                                                                                               | `rental_applications`                                                     |
| `GET`  | `/rentals/staff/applications`                            | Bearer (`staff`)                       | List rental applications assigned to the calling staff member. Query: `{ status?, after_created_at?, after_id?, limit? }`                                                                                                                                                                                                                                        | `rental_applications`                                                     |
| `POST` | `/rentals/staff/applications/:applicationId/approve`     | Bearer (`staff`, `moderator`, `admin`) | Final approval (`landlord_approved -> approved`). Body: `{ agreed_rent?, deposit_amount?, planned_start?, planned_end?, contract_terms?, note? }`. Atomically creates active `contracts` + `contract_events`, cancels any open viewing request, and completes the staff assignment. Returns `{ application, contract }`. `409` on Rule B01 availability conflict | `rental_applications`, `contracts`, `contract_events`, `viewing_requests` |
| `POST` | `/rentals/staff/applications/:applicationId/refuse`      | Bearer (`staff`, `moderator`, `admin`) | Final refusal (`landlord_approved -> refused`). Body: `{ note? }`. Atomically cancels any open viewing request and closes linked staff assignment                                                                                                                                                                                                                | `rental_applications`, `viewing_requests`                                 |

---

# 3 · `rentals/internal/extensions`

> **Owns:** `extension_requests`

## 3.1 Tenant Endpoints (`standard`)

| Method | Path                                        | Auth                                                           | Description                                                                                                                                                                                                                                                                                  | Tables                            |
| ------ | ------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `POST` | `/rentals/contracts/:contractId/extensions` | Bearer (`standard`)                                            | Submit a lease extension request (`201 Created`) for an owned `active` contract after pre-flight Rule B01 availability check (excluding this contract). Body: `{ requested_end, note? }` (`requested_end > planned_end`). `409` if not active, open extension exists, or listing unavailable | `extension_requests`, `contracts` |
| `GET`  | `/rentals/extensions/me`                    | Bearer (`standard`)                                            | List caller's lease extension requests. Query: `{ status?, after_created_at?, after_id?, limit? }`                                                                                                                                                                                           | `extension_requests`, `contracts` |
| `GET`  | `/rentals/extensions/:requestId`            | Bearer (`standard`, `landlord`, `staff`, `moderator`, `admin`) | Get single extension request (scoped to tenant, property landlord, assigned staff, moderator, or admin)                                                                                                                                                                                      | `extension_requests`, `contracts` |
| `POST` | `/rentals/extensions/:requestId/withdraw`   | Bearer (`standard`)                                            | Withdraw own `pending` or `landlord_approved` extension request (`status -> withdrawn`). Body: `{ note? }`. Cancels linked staff assignment if any                                                                                                                                           | `extension_requests`              |

## 3.2 Landlord Decision Endpoints (`landlord`)

| Method | Path                                              | Auth                | Description                                                                                                                              | Tables                                  |
| ------ | ------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `GET`  | `/rentals/landlord/extensions`                    | Bearer (`landlord`) | List incoming extension requests on landlord properties. Query: `{ status?, contract_id?, after_created_at?, after_id?, limit? }`        | `extension_requests`, `contracts`       |
| `POST` | `/rentals/landlord/extensions/:requestId/approve` | Bearer (`landlord`) | Landlord approves `pending` extension request (`pending -> landlord_approved`). Body: `{ note? }`                                        | `extension_requests`                    |
| `POST` | `/rentals/landlord/extensions/:requestId/refuse`  | Bearer (`landlord`) | Landlord refuses `pending` extension request (`pending -> refused`) and logs `extension_refused` in `contract_events`. Body: `{ note? }` | `extension_requests`, `contract_events` |

## 3.3 Moderation & Staff Finalization Endpoints

| Method | Path                                               | Auth                                   | Description                                                                                                                                                                                                                                     | Tables                                               |
| ------ | -------------------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `GET`  | `/rentals/moderation/extensions`                   | Bearer (`moderator`, `admin`)          | List extension moderation queue. Query: `{ status?, unassigned? (true\|false), contract_id?, after_created_at?, after_id?, limit? }`                                                                                                            | `extension_requests`, `contracts`                    |
| `POST` | `/rentals/moderation/extensions/:requestId/assign` | Bearer (`moderator`, `admin`)          | Dispatch active office staff (`concern_code = 'extension'`) for a `landlord_approved` unassigned extension request. Body: `{ staff_id, priority?, due_at?, notes? }`. `409` if not `landlord_approved` or already assigned                      | `extension_requests`                                 |
| `GET`  | `/rentals/staff/extensions`                        | Bearer (`staff`)                       | List extension requests assigned to calling staff user. Query: `{ status?, after_created_at?, after_id?, limit? }`                                                                                                                              | `extension_requests`, `contracts`                    |
| `POST` | `/rentals/staff/extensions/:requestId/approve`     | Bearer (`staff`, `moderator`, `admin`) | Final approval (`landlord_approved -> approved`). Body: `{ note? }`. Atomically updates `contracts.planned_end`, logs `extension_approved` in `contract_events`, and completes linked staff assignment. `409` on Rule B01 availability conflict | `extension_requests`, `contracts`, `contract_events` |
| `POST` | `/rentals/staff/extensions/:requestId/refuse`      | Bearer (`staff`, `moderator`, `admin`) | Final refusal (`landlord_approved -> refused`), logs `extension_refused` in `contract_events`, and closes linked staff assignment. Body: `{ note? }`                                                                                            | `extension_requests`, `contract_events`              |

---

# 4 · `rentals/internal/viewings`

> **Owns:** `viewing_requests`, `viewing_appointments`

## 4.1 Applicant Endpoints (`standard`)

| Method | Path                                           | Auth                                                           | Description                                                                                                                                                                                                                                                                         | Tables                                     |
| ------ | ---------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `POST` | `/rentals/applications/:applicationId/viewing` | Bearer (`standard`)                                            | Request a property viewing (`201 Created`) for caller's open (`pending` or `landlord_approved`) rental application. Body: `{ requested_time, note? }`. `409` if an open viewing request already exists (`uq_viewing_requests_open_application`) or application status is ineligible | `viewing_requests`, `rental_applications`  |
| `GET`  | `/rentals/viewings/me`                         | Bearer (`standard`)                                            | List caller's viewing requests. Query: `{ status?, after_created_at?, after_id?, limit? }`                                                                                                                                                                                          | `viewing_requests`, `viewing_appointments` |
| `GET`  | `/rentals/viewings/:requestId`                 | Bearer (`standard`, `landlord`, `staff`, `moderator`, `admin`) | Get single viewing request with privacy-safe `applicant`, `listing` (address via `PropertiesFacade.getListingViewingDetails`), and embedded `appointment` (if scheduled)                                                                                                            | `viewing_requests`, `viewing_appointments` |
| `POST` | `/rentals/viewings/:requestId/cancel`          | Bearer (`standard`)                                            | Cancel own open viewing request (`pending`, `landlord_approved`, or `approved` → `cancelled`). Body: `{ note? }`. Closes any linked staff assignment and marks any scheduled appointment `outcome = 'cancelled'`                                                                    | `viewing_requests`, `viewing_appointments` |

## 4.2 Landlord Decision Endpoints (`landlord`)

| Method | Path                                            | Auth                | Description                                                                                                                                                           | Tables                                     |
| ------ | ----------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `GET`  | `/rentals/landlord/viewings`                    | Bearer (`landlord`) | List viewing requests on owned listings with privacy-safe applicant summaries. Query: `{ status?, apartment_id?, listing_id?, after_created_at?, after_id?, limit? }` | `viewing_requests`, `viewing_appointments` |
| `POST` | `/rentals/landlord/viewings/:requestId/approve` | Bearer (`landlord`) | Landlord approves `pending` viewing request (`pending -> landlord_approved`). Body: `{ note? }`                                                                       | `viewing_requests`                         |
| `POST` | `/rentals/landlord/viewings/:requestId/refuse`  | Bearer (`landlord`) | Landlord refuses `pending` viewing request (`pending -> refused`). Body: `{ note? }`                                                                                  | `viewing_requests`                         |

## 4.3 Moderation & Staff Scheduling / Outcome Endpoints

| Method | Path                                             | Auth                                   | Description                                                                                                                                                                                                                                                                                                           | Tables                                     |
| ------ | ------------------------------------------------ | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `GET`  | `/rentals/moderation/viewings`                   | Bearer (`moderator`, `admin`)          | Moderation queue of `landlord_approved` viewing requests. Query: `{ status? (landlord_approved), unassigned? (true\|false), listing_id?, after_created_at?, after_id?, limit? }`                                                                                                                                      | `viewing_requests`, `viewing_appointments` |
| `POST` | `/rentals/moderation/viewings/:requestId/assign` | Bearer (`moderator`, `admin`)          | Dispatch active office staff (`concern_code = 'viewing'`) for a `landlord_approved` unassigned viewing request. Body: `{ staff_id, priority?, due_at?, notes? }`. `409` if not `landlord_approved` or already assigned                                                                                                | `viewing_requests`                         |
| `GET`  | `/rentals/staff/viewings`                        | Bearer (`staff`)                       | List viewing requests assigned to calling staff user. Query: `{ status?, after_created_at?, after_id?, limit? }`                                                                                                                                                                                                      | `viewing_requests`, `viewing_appointments` |
| `POST` | `/rentals/staff/viewings/:requestId/schedule`    | Bearer (`staff`, `moderator`, `admin`) | Schedule viewing appointment (`landlord_approved -> approved`) and insert `viewing_appointments` row. Body: `{ scheduled_start, scheduled_end, note? }` (`scheduled_end > scheduled_start`)                                                                                                                           | `viewing_requests`, `viewing_appointments` |
| `POST` | `/rentals/staff/viewings/:requestId/outcome`     | Bearer (`staff`, `moderator`, `admin`) | Record viewing appointment outcome (`completed`, `no_show`, or `cancelled`) on an `approved` request with `outcome IS NULL`. Body: `{ outcome, note? }`. Syncs linked staff assignment (`completeAssignment` for `completed`/`no_show`; `cancelAssignment` + `viewing_requests.status = 'cancelled'` for `cancelled`) | `viewing_appointments`, `viewing_requests` |
| `POST` | `/rentals/staff/viewings/:requestId/refuse`      | Bearer (`staff`, `moderator`, `admin`) | Refuse a `landlord_approved` viewing request (`landlord_approved -> refused`) and cancel any linked staff assignment. Body: `{ note? }`                                                                                                                                                                               | `viewing_requests`                         |

---

# 5 · `rentals.facade.ts` & `public/`

No HTTP endpoints. Provides the cross-module boundary consumed by `Discovery` and `Reviews`:

- `isListingAvailable(listingId, start, end)` — Returns `boolean` for half-open `[start, end)` availability using Rule B01
- `findUnavailableListingIdsInWindow(listingIds, start, end)` — Batch availability filter returning `ReadonlySet<string>` of unavailable listing IDs for `Discovery`
- `getContractForReview(contractId)` — Returns `PublicContractReviewContext | null` (`contractId`, `status`, `tenantUserId`, `landlordId`, `listingId`, `apartmentId`, `plannedStart`, `plannedEnd`) for `Reviews`

_(Rentals depends on `Identity`, `Properties`, and `Operations`; it must never be imported by `Properties` or `Operations`.)_

---

# Rentals State Machines

## Rental Application (`rental_applications.status`)

```text
pending (default, assignment_id IS NULL)
   ├── POST /rentals/applications/:applicationId/withdraw ──► withdrawn
   ├── POST /rentals/landlord/applications/:applicationId/refuse ──► refused
   ▼  POST /rentals/landlord/applications/:applicationId/approve
landlord_approved
   ├── POST /rentals/applications/:applicationId/withdraw ──► withdrawn (cancels assignment + open viewings)
   ├── POST /rentals/staff/applications/:applicationId/refuse ──► refused (cancels assignment + open viewings)
   ▼  POST /rentals/staff/applications/:applicationId/approve (creates active contract)
approved (terminal; cancels open viewings, completes assignment)
```

## Contract (`contracts.status`)

```text
active (created atomically on application final approval)
   ├── POST /rentals/contracts/:contractId/complete ──► completed ──► DELETE ──► deleted
   └── POST /rentals/contracts/:contractId/cancel   ──► cancelled ──► DELETE ──► deleted
```

## Extension Request (`extension_requests.status`)

```text
pending (default)
   ├── POST /rentals/extensions/:requestId/withdraw ──► withdrawn
   ├── POST /rentals/landlord/extensions/:requestId/refuse ──► refused
   ▼  POST /rentals/landlord/extensions/:requestId/approve
landlord_approved
   ├── POST /rentals/extensions/:requestId/withdraw ──► withdrawn
   ├── POST /rentals/staff/extensions/:requestId/refuse ──► refused
   ▼  POST /rentals/staff/extensions/:requestId/approve (updates contract planned_end)
approved
```

## Viewing Request (`viewing_requests.status`)

```text
pending (default)
   ├── POST /rentals/viewings/:requestId/cancel ──► cancelled
   ├── POST /rentals/landlord/viewings/:requestId/refuse ──► refused
   ▼  POST /rentals/landlord/viewings/:requestId/approve
landlord_approved
   ├── POST /rentals/viewings/:requestId/cancel ──► cancelled
   ├── POST /rentals/staff/viewings/:requestId/refuse ──► refused
   ▼  POST /rentals/staff/viewings/:requestId/schedule (creates viewing_appointments)
approved
   ├── POST /rentals/viewings/:requestId/cancel ──► cancelled (appointment outcome = cancelled)
   └── POST /rentals/staff/viewings/:requestId/outcome (completed | no_show | cancelled)
```

---

# Protected & Restricted Fields

| Field                                                                    | Visibility / Rule                                                                                                                                                                   |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users.national_id`, `phone_number`, `email`, `landlords.business_phone` | **Never exposed** on Rentals responses (Rule B03). Only privacy-safe summaries (`user_id`, `display_name`, `profile_picture_url`, `rating_value`) are returned via `IdentityFacade` |
| `contracts.agreed_rent`, `deposit_amount`, `contract_terms`              | Snapshot preserved on `contracts` regardless of later listing price edits (Rule B02)                                                                                                |
| `assignment_id`                                                          | Operational reference visible to authorized participants and staff/moderators/admins                                                                                                |

---

# Pagination

All list endpoints use **keyset pagination** on `(created_at, id)` (or `(event_time, id)` for `GET /rentals/contracts/:contractId/events`) — never `LIMIT/OFFSET`:

```text
GET /rentals/applications/me?after_created_at=2026-12-01T12:00:00Z&after_id=420&limit=25
GET /rentals/contracts/12/events?after_event_time=2026-12-01T12:00:00Z&after_event_id=99&limit=25
```

---

# Endpoint Summary

| #   | Internal Sub-module             | Prefix(es)                                                                                                                                                                | Endpoints | Auth             |
| --- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------: | ---------------- |
| 1   | `contracts`                     | `/rentals/listings/:listingId/availability`, `/rentals/contracts/*`                                                                                                       |         8 | Mixed (1 public) |
| 2   | `applications`                  | `/rentals/applications/*`, `/rentals/landlord/applications/*`, `/rentals/moderation/applications/*`, `/rentals/staff/applications/*`                                      |        12 | All authed       |
| 3   | `extensions`                    | `/rentals/contracts/:contractId/extensions`, `/rentals/extensions/*`, `/rentals/landlord/extensions/*`, `/rentals/moderation/extensions/*`, `/rentals/staff/extensions/*` |        12 | All authed       |
| 4   | `viewings`                      | `/rentals/applications/:applicationId/viewing`, `/rentals/viewings/*`, `/rentals/landlord/viewings/*`, `/rentals/moderation/viewings/*`, `/rentals/staff/viewings/*`      |        13 | All authed       |
| 5   | `rentals.facade.ts` & `public/` | _(none — cross-module boundary)_                                                                                                                                          |         0 | —                |
|     | **Total**                       |                                                                                                                                                                           |    **45** |                  |
