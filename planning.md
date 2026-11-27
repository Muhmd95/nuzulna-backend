# Summary Execution & Feature Delivery Plan

This document outlines the sequential feature slices (F1 through F12) for the **Nuzulna Backend** modular monolith. It details each slice's owning modules, database tables in PostgreSQL (migrations `0001`–`0010`) vs. planned ERD entities, prerequisite dependencies, and functional scope.

---

## Summary Execution Matrix

| # | Feature Slice | Owning Modules | Database Tables (Current `0001`–`0010`) | Depends On | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **F1** | **DB Pool & Base Accounts/Auth** | `Platform/database`, `Identity` | `users`, `profiles`, `profile_languages`, `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens` | — | Establishes PostgreSQL connection pool (`pg`) and Prisma SQL migration runner. Implements base user account lifecycle (`account_status` defaults to `pending_verification`; `active` requires `national_id`), credentials/OAuth, sessions, email verification tokens, and normalized profiles/languages. |
| **F2** | **Disjoint Roles & Academic Directory** | `Identity` | `universities`, `campuses`, `landlords`, `staff`, `moderators`, `admins` | F1 | Manages the university/campus reference directory (`universities`, `campuses`) and disjoint role subtypes (`landlords`, `staff`, `moderators`, `admins`) enforced via `BEFORE INSERT` triggers (`enforce_subtype_disjointness()`). Note: `students` was dropped in migration `0010`, and `admins.permissions` was removed (`admins` acts by role). |
| **F3** | **Property Inventory & Proximity** | `Properties` | `apartments`, `apartment_photos`, `rooms`, `amenities`, `apartment_amenities` | F2 | Landlord physical accommodation inventory CRUD. Supports whole apartments, photos, private rooms (`capacity = 1`; pricing lives on `listings` after `rooms.rent` was dropped in `0010`), and amenities catalog with quantities. *(Planned in ERD for a later migration: `NEAR` campus proximity.)* |
| **F4** | **Staff Assignments Engine** | `Operations` | `staff_assignments`, `assignment_events` | F2 | Lean, cycle-free dispatch engine for internal operations. Moderators assign and track tasks (`concern_code`: `verification`, `viewing`, `application`, `extension`, `maintenance`, `conversation`) with append-only `assignment_events` audit history. Manages staff working hours and schedules. |
| **F5** | **Verification & Listings** | `Properties` | `verification_requests`, `apartment_verifications`, `listings` | F3, F4 | Splits pre-inspection requests (`verification_requests`, linked via `assignment_id` to `staff_assignments`) from inspection reports (`apartment_verifications`, PK = `request_id`). Landlords manage advertised `listings` (`whole` or `rooms` mode), gating publication on passing verification. |
| **F6** | **Availability Queries & Listing Search** | `Rentals`, `Discovery` | *(Reads `contracts`, `rental_applications`, `listings`, `apartments`, `rooms`)* | F5 | Temporal availability and conflict checking executed directly via SQL queries over `contracts` (`planned_start`, `planned_end`, `status`) joined to `rental_applications` and `listings` (`calendar_entries` was removed from scope). Powers date-aware search in Discovery. |
| **F7** | **Applications & Viewings** | `Rentals`, `Viewings`, `Properties` | `rental_applications`, `viewing_requests`, `viewing_appointments` | F4, F5, F6 | Customer formal rental offers (`rental_applications`) with optional `assignment_id` for staff mediation. Viewings attach `viewing_requests` (1:1 per application) and `viewing_appointments` (PK = `request_id`), coordinating with Operations staff availability. |
| **F8** | **Contracts & Lease Events** | `Rentals` | `contracts`, `contract_events` | F6, F7 | Converts approved applications into binding `contracts` (1:1 per `rental_application_id`, `ON DELETE RESTRICT`), stores `contract_terms` as `jsonb` (GIN-indexed), records `actual_move_in`/`actual_move_out`, and logs `contract_events`. Co-living overlap checks derive directly from overlapping `contracts` for the same `apartment_id` (`stays` was removed from scope). |
| **F9** | **Lease Extensions** | `Rentals` | `extension_requests` | F6, F8 | Tenant workflow to submit lease extension requests (`extension_requests`). Checks `contracts` for conflicting reservations and atomically updates `contracts.planned_end` upon approval. *(Note: `extension_requests.assignment_id` FK to `staff_assignments` is planned for a later migration.)* |
| **F10** | **Property & Person Reviews** | `Reviews` | `property_reviews`, `person_reviews` | F8 | Standalone flattened review tables (the `reviews` superclass and `reviewer_id` were dropped in migration `0009`). Reviewer identity is derived via `contract_id -> contracts -> rental_applications.user_id`; reviewed property is derived via `listings.apartment_id`; person-review eligibility requires overlapping `contracts` for the same `apartment_id` (plus app-enforced anti-self-review). |
| **F11** | **Matching, Posts & Proposals** | `Discovery` | *None yet* *(planned in ERD: `HOUSE_WANTING_POST`, `PROPOSAL`)* | F2, F3 | Community-driven accommodation discovery: preferences matching using `profiles.preferences` JSONB, housing-wanted posts, and landlord proposals. Tables will be added in an upcoming migration. |
| **F12** | **Notifications & Empty Scaffolds** | `Platform/notifications`, `Communication`, `Maintenance` | *None yet* *(planned in ERD: `NOTIFICATION`; `Communication` & `Maintenance` deferred)* | F4, F8, F11 | Event-driven in-app `NOTIFICATION` storage (planned in ERD for a later migration). `Communication` (`CONVERSATION`/`MESSAGES`) and `Maintenance` (`MAINTENANCE_REQUEST`) were removed from the current ERD and remain empty NestJS scaffolds for potential future use. |

---

## Visual Dependency Pipeline

```mermaid
flowchart TD
  F1["F1: DB Pool & Base Accounts/Auth"] --> F2["F2: Disjoint Roles & Academic Directory"]
  F2 --> F3["F3: Property Inventory"]
  F2 --> F4["F4: Staff Assignments Engine"]
  F3 --> F5["F5: Verification & Listings"]
  F4 --> F5
  F5 --> F6["F6: Contract-Based Availability & Search"]
  F4 --> F7["F7: Applications & Viewings"]
  F5 --> F7
  F6 --> F7
  F6 --> F8["F8: Contracts & Lease Events"]
  F7 --> F8
  F6 --> F9["F9: Lease Extensions"]
  F8 --> F9
  F8 --> F10["F10: Property & Person Reviews"]
  F2 --> F11["F11: Matching, Posts & Proposals (Planned)"]
  F3 --> F11
  F4 --> F12["F12: Notifications (Planned) & Deferred Scaffolds"]
  F8 --> F12
  F11 --> F12

  classDef slice fill:#e1f5fe,stroke:#0288d1,stroke-width:2px;
  class F1,F2,F3,F4,F5,F6,F7,F8,F9,F10,F11,F12 slice;
```
