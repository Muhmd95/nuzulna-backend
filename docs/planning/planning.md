# Summary Execution & Feature Delivery Plan

This document outlines the sequential feature slices (F1 through F12) for the **Nuzulna Backend** modular monolith. It details each slice's owning modules, database tables created, prerequisite dependencies, and functional scope.

---

## Summary Execution Matrix

| # | Feature Slice | Owning Modules | Key Tables Created | Depends On | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **F1** | **DB Pool & Base Accounts/Auth** | `Platform/database`, `Identity` | `users` | — | Establishes PostgreSQL connection pool and database migration/driver infrastructure. Implements base user account lifecycle (`users` table), password hashing, JWT authentication, token refresh, `/me` profile endpoints, and physical account deactivation. |
| **F2** | **Disjoint Roles & Universities** | `Identity` | `universities`, `campuses`, `students`, `landlords`, `staff`, `moderators`, `admins` | F1 | Seeds and manages the academic directory (`universities`, `campuses`) and implements disjoint subtype records (`d`). Handles student university-email verification (`verified_by`, `verified_at`), landlord business registration details, and administrative/staff credentials. |
| **F3** | **Property Inventory & Proximity** | `Properties` | `apartments`, `rooms`, `amenities`, `apartment_amenities` (`provides`), `apartment_campus_proximity` (`near`) | F2 | Landlord physical accommodation inventory CRUD. Supports whole apartments, individual rooms with bed capacity, amenities catalog with quantities, and campus proximity distance calculations (`<NEAR>`). |
| **F4** | **Staff Assignments Engine** | `Operations` | `staff_assignments` | F2 | Lean, cycle-free dispatch engine for internal operations. Moderators assign and track tasks with polymorphic types (`verification`, `viewing`, `application`, `extension`, `maintenance`). Manages staff working hours, scheduled availability slots, and staff queue tracking. |
| **F5** | **Verification & Listings** | `Properties` | `apartment_verifications`, `listings` | F3, F4 | On-site physical inspection workflows (`apartment_verifications`) dispatched to staff via Operations. Allows landlords to create and manage advertised `listings` (`whole_apartment`, `private_room`, `shared_room`), strictly gating publication on passing verification. |
| **F6** | **Calendar Engine & Search** | `Rentals`, `Discovery` | `calendar_entries` | F5 | The core temporal availability engine (`calendar_entries`) using half-open `[start, end)` intervals to track capacity and detect date conflicts across whole-apartment vs. room places. Enables date-aware and campus-proximity search in Discovery. |
| **F7** | **Applications & Viewings** | `Rentals`, `Viewings`, `Properties` | `rental_applications`, `viewing_requests`, `viewing_appointments` | F4, F5, F6 | Customer formal rental offers (`rental_applications`) with optional `wants_viewing` flag. Auto-triggers accompanied `viewing_requests`; coordinates with staff schedules via Operations to book on-site `viewing_appointments` and advance application state. |
| **F8** | **Contracts & Co-Living STAYs** | `Rentals` | `rental_contracts`, `stays` | F6, F7 | Converts approved applications into binding `rental_contracts`. Atomically locks `calendar_entries` upon contract confirmation. Automatically computes and materializes co-living `stays` overlap records (`person_1`, `person_2`, duration) for occupants sharing an apartment/room. |
| **F9** | **Lease Extensions** | `Rentals` | `extension_requests` | F6, F8 | Tenant workflow to submit lease extension requests (`extension_requests`). Checks the calendar engine for conflicting reservations and atomically updates `rental_contracts.planned_end` and `calendar_entries.end_date` upon staff/landlord approval. |
| **F10** | **Property & Person Reviews** | `Reviews` | `reviews`, `property_reviews`, `person_reviews` | F8 | Verified review and rating engine. Gates property review eligibility on completed/active `rental_contracts` and aggregates ratings on apartments. Gates roommate peer reviews on verified overlapping `stays` records while enforcing anti-self-review rules. |
| **F11** | **Matching, Posts & Proposals** | `Discovery` | `posts`, `proposals` | F2, F3 | Community-driven accommodation discovery: student housemate matching algorithm based on university, study year, and living preferences JSONB. Customer housing-wanted `posts` board and landlord `proposals` with staff mediation. |
| **F12** | **Chat, Notifications & Maintenance** | `Communication`, `Platform`, `Maintenance` | `conversations`, `messages`, `notifications`, `maintenance_requests` | F4, F8, F11 | Context-bound staff-mediated communication threads enforcing strict customer-landlord segregation (`customer_staff` and `landlord_staff`), global event-driven in-app notifications, and tenant maintenance request ticketing filed under active contracts. |

---

## Visual Dependency Pipeline

```mermaid
flowchart TD
  F1["F1: DB Pool & Base Accounts/Auth"] --> F2["F2: Disjoint Roles & Universities"]
  F2 --> F3["F3: Property Inventory & Proximity"]
  F2 --> F4["F4: Staff Assignments Engine"]
  F3 --> F5["F5: Verification & Listings"]
  F4 --> F5
  F5 --> F6["F6: Calendar Engine & Search"]
  F4 --> F7["F7: Applications & Viewings"]
  F5 --> F7
  F6 --> F7
  F6 --> F8["F8: Contracts & Co-Living STAYs"]
  F7 --> F8
  F6 --> F9["F9: Lease Extensions"]
  F8 --> F9
  F8 --> F10["F10: Property & Person Reviews"]
  F2 --> F11["F11: Matching, Posts & Proposals"]
  F3 --> F11
  F4 --> F12["F12: Chat, Notifications & Maintenance"]
  F8 --> F12
  F11 --> F12

  classDef slice fill:#e1f5fe,stroke:#0288d1,stroke-width:2px;
  class F1,F2,F3,F4,F5,F6,F7,F8,F9,F10,F11,F12 slice;
```
