# Module Dependencies and Inter-Module Contracts

This document defines the definitive architectural dependencies, data ownership boundaries, and inter-module contracts for the **Nuzulna Backend Modular Monolith**. It aligns the modular NestJS architecture with the settled **Entity-Relationship Diagram (ERD with Attributes)** (`Nuzulna_entities_with_attributes.drawio` / `Nuzulna_ERD.drawio.xml`).

---

## 1. Architectural Dependency Graph (DAG)

The system forms a **Strictly Directed Acyclic Graph (DAG)**. An arrow `A --> B` denotes that module `A` may import and inject module `B`'s public facade/module (`A` depends on `B`).

```mermaid
graph TD
  Identity["2. Identity<br/><i>(Base users, roles, academics)</i>"]
  Operations["4. Operations<br/><i>(Staff assignments & schedules)</i>"] --> Identity
  Properties["3. Properties<br/><i>(Apartments, rooms, amenities, listings)</i>"] --> Identity
  Properties --> Operations
  Rentals["5. Rentals<br/><i>(Calendar, applications, contracts, stays)</i>"] --> Properties
  Rentals --> Operations
  Rentals --> Identity
  Viewings["6. Viewings<br/><i>(Viewing requests & appointments)</i>"] --> Rentals
  Viewings --> Properties
  Viewings --> Operations
  Viewings --> Identity
  Discovery["7. Discovery<br/><i>(Search, matching, posts, proposals)</i>"] --> Properties
  Discovery --> Rentals
  Discovery --> Identity
  Reviews["8. Reviews<br/><i>(Property reviews & housemate reviews)</i>"] --> Rentals
  Reviews --> Properties
  Reviews --> Identity
  Communication["9. Communication<br/><i>(Mediated conversation threads & messages)</i>"] --> Identity
  Communication --> Operations
  Maintenance["10. Maintenance (Deferred)<br/><i>(Tenant maintenance requests)</i>"] --> Rentals
  Maintenance --> Operations
  Maintenance --> Identity

  classDef core fill:#e1f5fe,stroke:#0288d1,stroke-width:2px;
  class Identity,Operations,Properties,Rentals,Viewings,Discovery,Reviews,Communication,Maintenance core;
```

> **Platform (1. Shared Technical Infrastructure)**: Global technical foundation (telemetry, logging, configuration, database adapter, and notifications event-listener). In accordance with the boundary rules, **technical platform code never imports or depends on business domain modules**.

---

## 2. Dependency Summary Matrix

| Module | Allowed Outgoing Dependencies | Core Rationale for Dependencies |
| :--- | :--- | :--- |
| **1. Platform (Notifications)** | *None (Global Infrastructure)* | Consumes decoupled domain events; provides in-app notification queries & read-receipts. |
| **2. Identity** | *None* | Root master data. Zero business dependencies. |
| **4. Operations** | `Identity` | Dispatches tasks to `STAFF` and checks `MODERATOR` permissions. Completely decoupled from domain entities via polymorphic `task_type`. |
| **3. Properties** | `Identity`, `Operations` | Validates `LANDLORD` ownership; links campus `<NEAR>` distances; dispatches inspection tasks to `Operations`. |
| **5. Rentals** | `Properties`, `Identity`, `Operations` | Binds applications & calendar reservations to inventory/listings; verifies tenant/landlord identities; creates staff mediation tasks. |
| **6. Viewings** | `Rentals`, `Properties`, `Operations`, `Identity` | Accompanies rental applications (`ACCOMPANIED WITH`); fetches property access details; checks staff schedules and dispatches viewing tasks. |
| **7. Discovery** | `Properties`, `Rentals`, `Identity` | Queries published listings & amenities; verifies live date-availability; matches housemates via student profiles & living preferences. |
| **8. Reviews** | `Rentals`, `Properties`, `Identity` | Validates lease history (`RENTAL_CONTRACT`) and co-living overlap (`STAY`); aggregates property rating; prevents self-review. |
| **9. Communication** | `Identity`, `Operations` | Enforces staff-mediated messaging (Customer $\leftrightarrow$ Staff and Landlord $\leftrightarrow$ Staff); routes to assigned staff. |
| **10. Maintenance** | `Rentals`, `Operations`, `Identity` | Verifies reporting user is an active tenant under an active `RENTAL_CONTRACT`; dispatches repair tasks via `Operations`. |

---

## 3. Deep Dive: What Each Module Depends on the Other For

### 1. Platform (Shared Technical Infrastructure)
- **Sub-modules**: `notifications`, `configuration`, `database`, `http`, `logger`, `telemetry`.
- **ERD Entity Owned**: `NOTIFICATION` (`notification_id` PK, `user_id` FK, `message`, `is_read`, `created_at`).
- **Dependencies**: **None** (cannot depend on business modules).
- **How it handles cross-module triggers**:
  - Business modules emit domain events (e.g., `rental_application.submitted`, `viewing.scheduled`, `contract.confirmed`, `review.unlocked`, `proposal.created`).
  - `Platform/notifications` listens to these events via NestJS `EventEmitter2` and writes the in-app `NOTIFICATION` record.
  - Endpoints exposed: `GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id/read`.

---

### 2. Identity
- **Sub-modules**:
  - `accounts`: Base `USER` entity, `/me`, profile CRUD, account status (`active`, `suspended`), physical deactivation.
  - `authentication`: Login, logout, refresh tokens, password hashing, JWT strategy, and role guards.
  - `roles`: Disjoint subtype records: `STUDENT`, `LANDLORD`, `STAFF`, `MODERATOR`, `ADMIN`.
  - `academics`: `UNIVERSITY` and `CAMPUS` seed and directory; student university-email verification (`verified_by`, `verified_at`).
- **ERD Entities Owned**:
  - `USER`, `STUDENT`, `LANDLORD`, `STAFF`, `MODERATOR`, `ADMIN`, `UNIVERSITY`, `CAMPUS`.
- **Dependencies**: **None**.
- **What it provides to other modules via `IdentityFacade`**:
  - `verifyUserExists(userId: string)`: Asserts base user existence and active status.
  - `verifyLandlord(userId: string)`: Asserts landlord subtype existence for property registration.
  - `getStaff(staffId: string)`: Retrieves staff profile and active status for task assignments.
  - `verifyModerator(userId: string)`: Validates moderator authority for staff dispatch.
  - `getCampus(campusId: string)`: Validates campus references for `<NEAR>` proximity distances.
  - `getStudentAcademicProfile(userId: string)`: Returns university, study year, and preferences for housemate matching.

---

### 4. Operations
- **Sub-modules**:
  - `assignments`: `STAFF_ASSIGNMENTS` management (`assignment_id` PK, `assigned_at`, `scheduled_start`, `scheduled_end`, `task_type`, `work_status`, `notes`).
  - `schedules`: Staff working hours and scheduled availability slots.
- **ERD Entities Owned**:
  - `STAFF_ASSIGNMENTS` (dispatched by `MODERATOR`, performed by `STAFF`).
- **Allowed Dependencies**: `Identity`.
- **Why it depends on Identity**:
  - Validates that the assignee is an active `STAFF` member.
  - Validates that the dispatcher has `MODERATOR` or `ADMIN` permissions.
- **Why it does NOT depend on domain modules (Cycle-Free Design)**:
  - Uses a polymorphic reference pattern: `task_type` (`verification | viewing | application | extension | maintenance`) and a target identifier (`reference_id`).
  - Staff views their assigned work queue without Operations needing static imports to `Apartment`, `Contract`, etc.
- **What it provides to other modules via `OperationsFacade`**:
  - `createAssignment(dto: CreateStaffAssignmentDto)`: Called by `Properties`, `Rentals`, `Viewings`, and `Maintenance` to queue staff work.
  - `getStaffAvailability(timeRange: TimeRange)`: Called by `Viewings` to find available staff for scheduling visits.

---

### 3. Properties
- **Sub-modules**:
  - `inventory`: Landlord CRUD for `APARTMENT`, `ROOM` (with `capacity`), `AMENITIES` (`PROVIDES` with `quantity`), and `NEAR` campus distances.
  - `verification`: `APARTMENT_VERIFICATION` (findings, checked items, inspection result: `approved | changes_required`).
  - `listings`: `LISTING` (rental modes: `whole_apartment`, `private_room`, `shared_room` via nullable `room_id`); publication gated on approved verification.
- **ERD Entities Owned**:
  - `APARTMENT`, `ROOM`, `AMENITIES`, `APARTMENT_VERIFICATION`, `LISTING`.
- **Allowed Dependencies**: `Identity`, `Operations`.
- **Why it depends on Identity**:
  - **Landlord ownership**: Confirms the creator of an apartment/listing has an active `LANDLORD` subtype.
  - **Campus proximity**: Validates `campus_id` for `<NEAR>` distance attributes.
- **Why it depends on Operations**:
  - When a landlord requests apartment verification, Properties calls `OperationsFacade.createAssignment({ task_type: 'verification', reference_id: apartmentId })`.
- **The Landlord-Intake Decision (Acyclic Guarantee)**:
  - **Note**: Incoming rental applications and lease extensions are part of the **Rentals** module. Placing `landlord-intake` inside Properties would create a circular dependency (`Properties <--> Rentals`). Therefore, `landlord-intake` is located inside **Rentals**, preserving a strictly unidirectional flow (`Rentals -> Properties`).
- **What it provides to other modules via `PropertiesFacade`**:
  - `getListing(listingId: string)`: Returns listing mode, price, deposit, and apartment/room capacity to Rentals and Discovery.
  - `getApartmentCapacity(apartmentId: string)`: Returns bedroom count, room capacities, and physical inventory constraints.
  - `verifyLandlordOwnsApartment(landlordId: string, apartmentId: string)`: Authorizes landlord intake views in Rentals.
  - `updateApartmentRating(apartmentId: string, aggregateRating: number)`: Called by Reviews to update the cached rating on `APARTMENT`.
  - `getListingViewingDetails(listingId: string)`: Provides location, unit address, and landlord contact info to Viewings.

---

### 5. Rentals
- **Sub-modules**:
  - `availability`: `CALENDAR_ENTRY` engine (`start_date`, `end_date`, `places_reserved`, `status`); half-open `[start, end)` conflict detection across whole-apartment vs private-room vs shared-room; blocks maintenance/owner dates.
  - `applications`: `RENTAL_APPLICATION` (`submitted_at`, `requested_start`, `requested_end`, `status`); supports optional `wants_viewing` flag.
  - `contracts`: `RENTAL_CONTRACT` (`planned_start`, `planned_end`, `agreed_rent`, `deposit_amount`, `status: Draft -> Confirmed -> Active -> Completed / Ended_early`). Atomically locks `CALENDAR_ENTRY` on confirmation. Records `actual_move_in` and `actual_move_out`.
  - `stays`: Auto-computes and queries co-living `STAY` overlap records (`person_1`, `person_2`, `rental_contract`, `duration`).
  - `extensions`: `EXTENSION_REQUEST`; checks calendar conflicts; atomically mutates `planned_end` and `CALENDAR_ENTRY.end_date`.
  - `landlord-intake`: Landlord dashboard queue of incoming rental applications and lease extension requests on their properties.
- **ERD Entities Owned**:
  - `CALENDAR_ENTRY`, `RENTAL_APPLICATION`, `RENTAL_CONTRACT`, `STAY`, `EXTENSION_REQUEST`.
- **Allowed Dependencies**: `Properties`, `Identity`, `Operations`.
- **Why it depends on Properties**:
  - **Inventory Validation**: Ensures the target `listing_id`, `apartment_id`, or `room_id` exists, is published, and matches requested dates and capacity.
  - **Landlord Intake Ownership**: Validates that the requesting landlord owns the apartment before displaying applicant queues.
- **Why it depends on Identity**:
  - Verifies applicant user status, national ID registration, and tenant/landlord roles.
- **Why it depends on Operations**:
  - Creates staff mediation assignments (`task_type: 'application' | 'extension'`) for negotiating terms and reviewing extensions.
- **Why it does NOT depend on Viewings (Acyclic Guarantee)**:
  - When an application is created with `wants_viewing = true`, Rentals sets `status = pending_viewing` and emits `rental_application.created`. Rentals never imports Viewings.
- **What it provides to other modules via `RentalsFacade`**:
  - `checkAvailability(listingId: string, range: DateRange)`: Consumed by Discovery search to filter available listings.
  - `advanceApplicationFromViewing(applicationId: string, outcome: ViewingOutcome)`: Consumed by Viewings to advance application status out of `pending_viewing`.
  - `isEligibleForPropertyReview(userId: string, apartmentId: string)`: Consumed by Reviews to verify the user completed a contract for that apartment.
  - `getOverlappingStays(userId: string)`: Consumed by Reviews to provide verified `STAY` pairs for person-to-person reviews.
  - `getActiveContract(userId: string, apartmentId: string)`: Consumed by Maintenance to verify current occupancy.

---

### 6. Viewings
- **Sub-modules**:
  - `requests`: `VIEWING_REQUEST` (`status`, `requested_at`, `requested_time`, `<ACCOMPANIED WITH>` `RENTAL_APPLICATION`).
  - `scheduling`: `VIEWING_APPOINTMENT` (`scheduled_start`, `scheduled_end`, `outcome: completed | no_show | cancelled`).
- **ERD Entities Owned**:
  - `VIEWING_REQUEST`, `VIEWING_APPOINTMENT`.
- **Allowed Dependencies**: `Rentals`, `Properties`, `Operations`, `Identity`.
- **Why it depends on Rentals**:
  - Links viewing requests to the accompanied `RENTAL_APPLICATION`.
  - Advances the rental application state out of `pending_viewing` upon appointment completion via `RentalsFacade.advanceApplicationFromViewing(...)`.
- **Why it depends on Properties**:
  - Obtains property unit address, access instructions, and landlord details via `PropertiesFacade.getListingViewingDetails(...)`.
- **Why it depends on Operations**:
  - Queries staff schedules via `OperationsFacade.getStaffAvailability(...)` and assigns the on-site visit (`task_type: 'viewing'`).
- **Why it depends on Identity**:
  - Obtains contact phone numbers and names for customer and assigned staff coordination.
- **What it provides to other modules via `ViewingsFacade`**:
  - Exposes viewing history and appointment details for customer activity feeds and staff dashboards.

---

### 7. Discovery
- **Sub-modules**:
  - `search`: Search published `LISTING`s filtered by campus proximity (`NEAR`), live date availability, budget, rental mode, amenities, and house rules.
  - `matching`: Student housemate search & compatibility score based on university, study year, and structured living preferences.
  - `posts`: Housing-wanted `POST` board created and managed by customers (`post_id`, `description`, `created_at`).
  - `proposals`: Landlord `PROPOSAL` (`proposal_id`, `proposed_rent`, `message`, `status`) submitted to a `POST`, mediated by staff.
- **ERD Entities Owned**:
  - `POST`, `PROPOSAL`.
- **Allowed Dependencies**: `Properties`, `Rentals`, `Identity`.
- **Why it depends on Properties**:
  - Queries published inventory, room details, amenities, and campus proximity distances (`NEAR`).
- **Why it depends on Rentals**:
  - Queries `RentalsFacade.checkAvailability(...)` to exclude units with booked calendar intervals.
- **Why it depends on Identity**:
  - Queries student academic attributes (`university_id`, `study_year`) and JSONB living `preferences` for housemate compatibility scoring.
  - Validates author IDs for posts and proposals.
- **What it provides to other modules**:
  - Public search and matching queries. No other business module depends on Discovery.

---

### 8. Reviews
- **Sub-modules**:
  - `property-reviews`: Submit & view `PROPERTY_REVIEW` for an `APARTMENT`. Computes aggregate property ratings.
  - `people-reviews`: Submit & view `PERSON_REVIEW` for a co-living housemate (`USER`).
- **ERD Entities Owned**:
  - `REVIEW` base, `PROPERTY_REVIEW`, `PERSON_REVIEW`.
- **Allowed Dependencies**: `Rentals`, `Properties`, `Identity`.
- **Why it depends on Rentals**:
  - **Property Review Gate**: Calls `RentalsFacade.isEligibleForPropertyReview(userId, apartmentId)` to ensure the reviewer lived in the apartment under a confirmed/completed contract.
  - **Person Review Gate**: Calls `RentalsFacade.getOverlappingStays(userId)` to ensure reviewer and target shared an overlapping `STAY` duration.
- **Why it depends on Properties**:
  - Calls `PropertiesFacade.updateApartmentRating(apartmentId, newAggregateRating)` after a review is published.
- **Why it depends on Identity**:
  - Prevents self-reviews (`reviewer_id != target_id`) and masks reviewer info if an account is deleted.
- **What it provides to other modules via `ReviewsFacade`**:
  - Aggregated ratings and review counts for property cards, listing pages, and user profiles.

---

### 9. Communication
- **Sub-modules**:
  - `conversations`: Context-bound `CONVERSATION` threads (`conversation_id` PK, `channel_type: customer_staff | landlord_staff`, `context_type: listing | viewing | application | contract | proposal | maintenance`, `status`, `created_at`).
  - `messages`: `MESSAGES` (`message_seq`, `body`, `sent_at`, sender: `USER` or `STAFF`).
- **ERD Entities Owned**:
  - `CONVERSATION`, `MESSAGES`.
- **Hard Business Rule**:
  - **Customer and landlord NEVER share a thread**. All communications are mediated through Staff channels (`customer_staff` or `landlord_staff`).
- **Allowed Dependencies**: `Identity`, `Operations`.
- **Why it depends on Identity**:
  - Verifies sender identity and enforces role boundaries (`USER` vs `STAFF`).
- **Why it depends on Operations**:
  - Resolves assigned staff members for active mediation tasks to route conversation notifications.
- **Decoupled Context Pattern**:
  - The conversation context is stored as a polymorphic pair (`context_type`, `context_id`). Communication does not require compile-time imports of all domain modules.

---

### 10. Maintenance (Deferred to Final Stage)
- **Sub-modules**:
  - `requests`: `MAINTENANCE_REQUEST` filed by tenant (`request_id` PK, `description`, `status: submitted | forwarded | completed`, `created_at`, `resolved_at`).
- **ERD Entities Owned**:
  - `MAINTENANCE_REQUEST`.
- **Allowed Dependencies**: `Rentals`, `Operations`, `Identity`.
- **Why it depends on Rentals**:
  - Verifies through `RentalsFacade.getActiveContract(userId, apartmentId)` that the user has an active lease for that unit.
- **Why it depends on Operations**:
  - Dispatches maintenance inspection/repair tasks via `OperationsFacade.createAssignment({ task_type: 'maintenance', reference_id: requestId })`.
- **Why it depends on Identity**:
  - Identifies the tenant and responsible staff member.
