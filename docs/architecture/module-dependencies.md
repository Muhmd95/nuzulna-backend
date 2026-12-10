# Module Dependencies and Inter-Module Contracts

This document defines the definitive architectural dependencies, data ownership boundaries, and inter-module contracts for the **Nuzulna Backend Modular Monolith**. It aligns the modular NestJS architecture with the PostgreSQL migrations (`0001`–`0010`) and the updated **Entity-Relationship Diagram (ERD)** (`docs/erd/Nuzulna_ERD-ER-with-attributes-organized.drawio.svg`).

---

## 1. Architectural Dependency Graph (DAG)

The system forms a **Strictly Directed Acyclic Graph (DAG)**. An arrow `A --> B` denotes that module `A` may import and inject module `B`'s public facade/module (`A` depends on `B`).

```mermaid
graph TD
  Identity["2. Identity<br/><i>(Users, profiles, auth, roles, academics)</i>"]
  Operations["4. Operations<br/><i>(Staff assignments & audit events)</i>"] --> Identity
  Properties["3. Properties<br/><i>(Apartments, rooms, amenities, verifications, listings)</i>"] --> Identity
  Properties --> Operations
  Rentals["5. Rentals<br/><i>(Applications, contracts, extensions, availability queries)</i>"] --> Properties
  Rentals --> Operations
  Rentals --> Identity
  Viewings["6. Viewings<br/><i>(Viewing requests & appointments)</i>"] --> Rentals
  Viewings --> Properties
  Viewings --> Operations
  Viewings --> Identity
  Discovery["7. Discovery<br/><i>(Search, matching; planned: posts, proposals)</i>"] --> Properties
  Discovery --> Rentals
  Discovery --> Identity
  Reviews["8. Reviews<br/><i>(Property reviews & person reviews)</i>"] --> Rentals
  Reviews --> Properties
  Reviews --> Identity
  Communication["9. Communication (Empty Scaffold)<br/><i>(Deferred / removed from current ERD)</i>"] --> Identity
  Communication --> Operations
  Maintenance["10. Maintenance (Empty Scaffold)<br/><i>(Deferred / removed from current ERD)</i>"] --> Rentals
  Maintenance --> Operations
  Maintenance --> Identity
  Admin["11. Admin<br/><i>(Super-admin user/role management & future dashboards)</i>"] --> Identity
  Admin --> Operations
  Admin --> Properties
  Admin --> Rentals
  Admin --> Viewings
  Admin --> Discovery
  Admin --> Reviews

  classDef core fill:#e1f5fe,stroke:#0288d1,stroke-width:2px;
  class Identity,Operations,Properties,Rentals,Viewings,Discovery,Reviews,Communication,Maintenance,Admin core;
```

> **Platform (1. Shared Technical Infrastructure)**: Global technical foundation (telemetry, logging, configuration, `pg` database pool, and notifications event-listener). In accordance with the boundary rules, **technical platform code never imports or depends on business domain modules**.

---

## 2. Dependency Summary Matrix

| Module | Allowed Outgoing Dependencies | Core Rationale for Dependencies |
| :--- | :--- | :--- |
| **1. Platform (Notifications)** | *None (Global Infrastructure)* | Consumes decoupled domain events; owns `NOTIFICATION` behavior (planned in ERD; no DB table yet). |
| **2. Identity** | *None* | Root master data (`users`, `profiles`, auth, roles, `universities`, `campuses`). Zero business dependencies. |
| **4. Operations** | `Identity` | Dispatches tasks to `staff` and checks `moderators` permissions. Completely decoupled via `concern_code` and `assignment_id` FKs on caller tables. |
| **3. Properties** | `Identity`, `Operations` | Validates `landlords` ownership; dispatches verification inspections to `Operations`. (`NEAR` campus proximity is planned in ERD.) |
| **5. Rentals** | `Properties`, `Identity`, `Operations` | Binds applications & contracts to `listings`; checks date availability directly via `contracts`; verifies applicant identities; creates staff mediation tasks. |
| **6. Viewings** | `Rentals`, `Properties`, `Operations`, `Identity` | Accompanies `rental_applications` (1:1 `viewing_requests`); fetches listing/apartment access details; checks staff schedules and dispatches viewing tasks. |
| **7. Discovery** | `Properties`, `Rentals`, `Identity` | Queries published `listings` & amenities; checks live availability via `Rentals`; matches users via `profiles.preferences` JSONB. (`HOUSE_WANTING_POST` & `PROPOSAL` planned in ERD.) |
| **8. Reviews** | `Rentals`, `Properties`, `Identity` | Derives reviewer & reviewed apartment via `contracts` -> `rental_applications` -> `listings`; verifies overlapping `contracts` on the same `apartment_id` for `person_reviews`; prevents self-review. |
| **9. Communication** | `Identity`, `Operations` | Empty scaffold kept for potential future use (removed from current ERD; 0 DB tables). |
| **10. Maintenance** | `Rentals`, `Operations`, `Identity` | Empty scaffold kept for potential future use (removed from current ERD; 0 DB tables). |
| **11. Admin** | `Identity`, `Operations`, `Properties`, `Rentals`, `Viewings`, `Discovery`, `Reviews` | Top-level super-admin back-office module (`/api/v1/admin/*`). Handles user moderation, staff/moderator/admin provisioning, and future cross-domain aggregation dashboards without creating cycles with `Identity`. |

---

## 3. Deep Dive: What Each Module Depends on the Other For

### 1. Platform (Shared Technical Infrastructure)
- **Sub-modules**: `notifications`, `configuration`, `database`, `http`, `logger`, `telemetry`.
- **PostgreSQL Tables Owned**: *None yet* *(planned in ERD: `NOTIFICATION`)*.
- **Dependencies**: **None** (cannot depend on business modules).
- **How it handles cross-module triggers**:
  - Business modules emit domain events (e.g., `rental_application.submitted`, `viewing.scheduled`, `contract.confirmed`, `review.unlocked`, `proposal.created`).
  - `Platform/notifications` listens to these events via NestJS `EventEmitter2` and will persist in-app `NOTIFICATION` records once its table migration is added.
  - Planned endpoints: `GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id/read`.

---

### 2. Identity
- **Sub-modules**:
  - `auth`: `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`; registration, login, logout, refresh tokens, password reset, email verification, global `JwtAuthGuard` and `RolesGuard`, and public decorators/types (`@Public()`, `@Roles(...)`, `@CurrentUser()`).
  - `users`: End-user profile management (`/me/profile*`, `/users/:userId/profile`), housemate discovery (`/users/housemates`), spoken languages (`profile_languages`), and landlord profile lookup (`/me/landlord`).
- **PostgreSQL Tables Owned (13)**:
  - `users`, `profiles`, `profile_languages`, `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`, `universities`, `campuses`, `landlords`, `staff`, `moderators`, `admins`.
  - *(Note: Super-admin management endpoints live in the top-level `Admin` module so back-office features and future dashboards can depend on all domain modules without breaking `Identity`'s zero-dependency rule.)*
- **Dependencies**: **None**.
- **What it provides to other modules via `IdentityFacade`**:
  - `verifyUserExists(userId)`: Asserts base user existence and active status (`national_id` present when `active`).
  - `verifyLandlord(userId)`: Asserts landlord subtype existence for property registration.
  - `getStaff(staffId)`: Retrieves staff profile and active status for task assignments.
  - `verifyModerator(userId)`: Validates moderator authority and `can_*` flags for staff dispatch.
  - `getCampus(universityId, campusName)`: Validates campus references for future `NEAR` proximity distances.
  - `getUserPreferences(userId)`: Returns profile preferences for discovery matching.

---

### 4. Operations
- **Sub-modules**:
  - `assignments`: `staff_assignments` (`assignment_id` PK, `concern_code`, `work_status`, `priority`, `scheduled_start`, `scheduled_end`, `row_version`) and append-only `assignment_events` (`concern_code` dropped in `0010`).
  - `schedules`: Staff working hours and scheduled availability slots.
- **PostgreSQL Tables Owned (2)**:
  - `staff_assignments`, `assignment_events`.
- **Allowed Dependencies**: `Identity`.
- **Why it depends on Identity**:
  - Validates that the assignee is an active `staff` member.
  - Validates that the dispatcher is a `moderators` or `admins` user.
- **Why it does NOT depend on domain modules (Cycle-Free Design)**:
  - Operations owns `staff_assignments` without referencing domain tables. Calling modules store a nullable `UNIQUE` `assignment_id` FK (`verification_requests`, `viewing_requests`, `rental_applications`; planned for `extension_requests` in a future migration).
- **What it provides to other modules via `OperationsFacade`**:
  - `createAssignment(dto)`: Called by `Properties`, `Rentals`, and `Viewings` to queue staff work.
  - `getStaffAvailability(timeRange)`: Called by `Viewings` to find available staff for scheduling visits.

---

### 3. Properties
- **Sub-modules**:
  - `inventory`: Landlord CRUD for `apartments`, `apartment_photos`, `rooms` (`capacity = 1` private rooms only; `rent` dropped in `0010`), `amenities`, and `apartment_amenities` (`quantity`). *(Planned in ERD: `NEAR` campus proximity.)*
  - `verification`: Split workflow (`0008`) — `verification_requests` (landlord request + `assignment_id` FK) and `apartment_verifications` (inspection report, PK = `request_id`).
  - `listings`: `listings` (`rental_mode`: `'whole' | 'rooms'`, `rent`, `deposit`, `payment_frequency`, `listing_status`); publication gated on passed verification.
- **PostgreSQL Tables Owned (8)**:
  - `apartments`, `apartment_photos`, `rooms`, `amenities`, `apartment_amenities`, `verification_requests`, `apartment_verifications`, `listings`. *(Planned in ERD: `NEAR`.)*
- **Allowed Dependencies**: `Identity`, `Operations`.
- **Why it depends on Identity**:
  - **Landlord ownership**: Confirms the creator of an apartment/listing has an active `landlords` subtype.
  - **Campus proximity (planned)**: Will validate `campuses` for `NEAR` distance records.
- **Why it depends on Operations**:
  - When a landlord submits a `verification_requests` row, Properties dispatches an inspection assignment via `OperationsFacade.createAssignment(...)` and links `assignment_id`.
- **The Landlord-Intake Decision (Acyclic Guarantee)**:
  - Incoming rental applications and lease extensions belong to **Rentals** (`landlord-intake`), preserving a strictly unidirectional flow (`Rentals -> Properties`).
- **What it provides to other modules via `PropertiesFacade`**:
  - `getListing(listingId)`: Returns listing mode, price, deposit, and apartment/room details to Rentals and Discovery.
  - `verifyLandlordOwnsApartment(landlordId, apartmentId)`: Authorizes landlord intake views in Rentals.
  - `updateApartmentRating(apartmentId, aggregateRating)`: Updates cached `apartments.rating` from Reviews.
  - `getListingViewingDetails(listingId)`: Provides unit address and landlord contact info to Viewings.

---

### 5. Rentals
- **Sub-modules**:
  - `availability`: Queries `contracts` (`planned_start`, `planned_end`, `status`) joined to `rental_applications` -> `listings` to detect conflicts across whole-apartment vs. private-room leases (`calendar_entries` was removed from scope).
  - `applications`: `rental_applications` (`requested_start`, `requested_end`, `status`, nullable `assignment_id`).
  - `contracts`: `contracts` (`planned_start`, `planned_end`, `actual_move_in`, `actual_move_out`, `agreed_rent`, `deposit_amount`, `contract_terms` JSONB + GIN index, `status: active | cancelled | completed | deleted`) and `contract_events`. Uses `ON DELETE RESTRICT` on `rental_application_id`.
  - `stays`: Computes/queries co-living overlap directly from overlapping `contracts` on the same `apartment_id` (`stays` table was removed from scope).
  - `extensions`: `extension_requests` (`requested_end`, `status`); checks `contracts` for conflicts before updating `contracts.planned_end`. *(Planned: `assignment_id` FK to `staff_assignments`.)*
  - `landlord-intake`: Landlord dashboard queue of incoming applications and extension requests on their properties.
- **PostgreSQL Tables Owned (4)**:
  - `rental_applications`, `contracts`, `contract_events`, `extension_requests`.
- **Allowed Dependencies**: `Properties`, `Identity`, `Operations`.
- **Why it depends on Properties**:
  - Validates that the target `listing_id` exists, is published, and resolves its `apartment_id` / `room_number` for overlap checks.
  - Validates landlord apartment ownership for `landlord-intake`.
- **Why it depends on Identity**:
  - Verifies applicant user status (`active` with `national_id`) and landlord identity.
- **Why it depends on Operations**:
  - Creates staff mediation assignments for `rental_applications` (and planned for `extension_requests`).
- **Why it does NOT depend on Viewings (Acyclic Guarantee)**:
  - Rentals never imports Viewings; Viewings references `rental_applications(id)`.
- **What it provides to other modules via `RentalsFacade`**:
  - `checkAvailability(listingId, range)`: Consumed by Discovery search to filter available listings against active/confirmed `contracts`.
  - `advanceApplicationFromViewing(applicationId, outcome)`: Consumed by Viewings after appointment completion.
  - `isEligibleForPropertyReview(userId, apartmentId)` / `getContractReviewContext(contractId)`: Verifies lease eligibility and resolves `reviewer_id` & `apartment_id`.
  - `hasOverlappingContract(reviewerUserId, reviewedUserId, apartmentId)`: Verifies co-living overlap directly from `contracts` for person reviews.

---

### 6. Viewings
- **Sub-modules**:
  - `requests`: `viewing_requests` (`status`, `requested_time`, 1:1 with `rental_application_id`, nullable `assignment_id` FK).
  - `scheduling`: `viewing_appointments` (PK = `request_id`, `scheduled_start`, `scheduled_end`, `outcome: completed | no_show | cancelled`).
- **PostgreSQL Tables Owned (2)**:
  - `viewing_requests`, `viewing_appointments`.
- **Allowed Dependencies**: `Rentals`, `Properties`, `Operations`, `Identity`.
- **Why it depends on Rentals**:
  - Links viewing requests to the accompanied `rental_applications` row and notifies Rentals on completion.
- **Why it depends on Properties**:
  - Obtains property address and landlord details via `PropertiesFacade.getListingViewingDetails(...)`.
- **Why it depends on Operations**:
  - Queries staff schedules and attaches `assignment_id` to `viewing_requests`.
- **Why it depends on Identity**:
  - Obtains contact info for applicant and assigned staff.
- **What it provides to other modules via `ViewingsFacade`**:
  - Exposes viewing history and appointment details for customer activity feeds and staff dashboards.

---

### 7. Discovery
- **Sub-modules**:
  - `search`: Search published `listings` filtered by date availability (`RentalsFacade`), budget, rental mode, and amenities. *(Campus proximity `NEAR` planned in ERD.)*
  - `matching`: User compatibility matching based on `profiles.preferences` JSONB (`students` was dropped in `0010`).
  - `posts` & `proposals`: Housing-wanted `HOUSE_WANTING_POST` and landlord `PROPOSAL` (planned in ERD; no DB tables yet).
- **PostgreSQL Tables Owned**: *None yet* *(planned in ERD: `HOUSE_WANTING_POST`, `PROPOSAL`)*.
- **Allowed Dependencies**: `Properties`, `Rentals`, `Identity`.
- **What it provides to other modules**:
  - Public search and matching queries. No other business module depends on Discovery.

---

### 8. Reviews
- **Sub-modules**:
  - `property-reviews`: Standalone `property_reviews` (`review_id` PK, `contract_id` UNIQUE FK -> `contracts(id) ON DELETE RESTRICT`, `rating`, `comment`, `condition_rating`, `accuracy_rating`, `cleanliness_rating`, `noise_rating`).
  - `people-reviews`: Standalone `person_reviews` (`review_id` PK, `reviewed_user_id` FK -> `users(user_id)`, `contract_id` FK -> `contracts(id) ON DELETE RESTRICT`, `rating`, `comment`, `communication_rating`, `respect_rating`, `cleanliness_rating`, `rules_adherence_rating`).
- **PostgreSQL Tables Owned (2)**:
  - `property_reviews`, `person_reviews` *(the `reviews` superclass and `reviewer_id` were dropped in migration `0009`)*.
- **Allowed Dependencies**: `Rentals`, `Properties`, `Identity`.
- **How Reviewer, Property, and Eligibility Are Derived (Complex Joins)**:
  - **Reviewer identity**: `contract_id -> contracts.rental_application_id -> rental_applications.user_id`.
  - **Reviewed property**: `contract_id -> contracts.rental_application_id -> rental_applications.listing_id -> listings.apartment_id`.
  - **Person review overlap**: `Rentals` verifies that the reviewer (`rental_applications.user_id`) and `reviewed_user_id` hold **overlapping `contracts` for the same `apartment_id`** (replacing `STAY`), while application logic prevents self-review (`reviewer_id != reviewed_user_id`).
- **Why it depends on Properties & Identity**:
  - Updates cached `apartments.rating` via `PropertiesFacade` and `profiles.rating_value` / target user checks via `IdentityFacade`.

---

### 9. Communication (Empty Scaffold / Deferred)
- **Sub-modules**: `conversations/`, `messages/` (empty controller/service/repository scaffolds).
- **PostgreSQL Tables Owned**: *None* (removed from current ERD; kept as an empty scaffold for potential future addition).
- **Allowed Dependencies**: `Identity`, `Operations`.

---

### 10. Maintenance (Empty Scaffold / Deferred)
- **Sub-modules**: `requests/` (empty controller/service/repository scaffold).
- **PostgreSQL Tables Owned**: *None* (removed from current ERD; kept as an empty scaffold for potential future addition).
- **Allowed Dependencies**: `Rentals`, `Operations`, `Identity`.

---

### 11. Admin
- **Sub-modules**:
  - `management`: Super-admin endpoints under `/api/v1/admin/*` for user moderation (`/admin/users/*`), staff provisioning & management (`/admin/staff/*`, including `min_salary`/`max_salary` filtering), moderator provisioning & permissions (`/admin/moderators/*`), and super-admin provisioning (`/admin/admins/*`).
  - *(Planned: `dashboard` slice backed by PostgreSQL views / materialized views for platform-wide aggregations.)*
- **Allowed Dependencies**: `Identity`, `Operations`, `Properties`, `Rentals`, `Viewings`, `Discovery`, `Reviews`.
- **No other business module depends on `Admin`**, keeping the module dependency graph strictly acyclic.
