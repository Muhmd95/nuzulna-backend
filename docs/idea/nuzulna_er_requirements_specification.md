# Nuzulna Apartment Rental Platform: ER Requirements Specification

**Course:** Introduction to Database Systems (SEM)  
**Institution:** Cairo University, Faculty of Engineering — Computer Engineering Department  
**Team Number:** 9  
**Phase:** Phase 1 (ERD) · Version 3.0 (Approved Scope Alignment, November 2026)  

This specification defines what the system keeps track of, how each entity is described, which values are unique, and how entities relate, so entities, attributes, keys, and relationships can be read directly from the text.

---

## 0. Reading Guide

### Notation
* **Entity Types:** Written in `CAPITALS` (e.g., `USER`, `APARTMENT`, `ROOM`).
* **Attribute Tags:**
  * `(K)`: Primary key
  * `(U)`: Unique attribute
  * `(P)`: Partial key of a weak entity
  * `(C)`: Composite attribute
  * `(M)`: Multivalued attribute
  * `(D)`: Derived attribute
  * `(O)`: Optional attribute (nullable)
  * Combined tags: e.g., `(M, C)` multivalued composite
* **Enumerations:** Values in braces `{Draft, Published}` represent allowed discrete states of an attribute.

### Participation & Cardinality
* `ENTITY (min,max)` indicates the participation of that entity in a relationship. `N` means unbounded.
* Example: `APARTMENT (1,N) has room* ROOM (1,1)` indicates every apartment must have at least one room, and each room belongs to exactly one apartment.
* An asterisk (`*`) marks an identifying relationship of a weak entity.

### Project Tiers
* **Core Tier:** Essential entities and relationships required for the complete rental journey (24 entities).
* **Stage 2 Tier:** Extended entities supporting bidirectional discovery, extensions, and maintenance reporting (4 entities).
* Total approved schema: **28 Entities** and **37 Relationships (R01–R37)**.

---

## 1. System Summary

Nuzulna is a managed, staff-mediated apartment rental ecosystem tailored for Egypt. It connects accommodation seekers with verified landlords through an operationally accountable platform. Rather than acting as an unmonitored classifieds board, Nuzulna establishes an end-to-end managed workflow where staff physically verify properties, accompany viewings, mediate communications, draft standard offers, and dispatch maintenance, supervised by operational moderators.

The system strictly supports **two rental formats**:
1. **Entire Apartment:** Exclusive lease of the whole residential unit.
2. **Private Room in a Shared Apartment:** Exclusive private bedroom (`capacity = 1`) with shared access to common areas (kitchen, bathroom, living area).  
*(Shared rooms and multi-occupancy per bedroom have been completely removed from scope).*

Customers and landlords never communicate directly. Field staff verify properties and accompany visits; desk-based moderators review inspection checklists to approve listing publications, verify student enrollment credentials, dispatch assignments to staff, and moderate stay reviews.

---

## 2. Data Requirements

### 2.1 Users and Specialization Hierarchy [Core]
The platform tracks every registered individual as a **USER**. For each user, the database stores:
* `user_id (K)`
* `name (C: first_name, last_name)`
* `email (U)`
* `password_hash`
* `phone_numbers (M)`
* `birth_date`
* `age (D)`
* `city`
* `bio (O)`
* `profile_photo (O)`
* `account_status {Active, Suspended}`
* `created_at`
* `living_preferences (C: smoking_allowed, quiet_hours_from, quiet_hours_to, daily_schedule, cleanliness_level, visitors_policy, pets_ok, budget_min, budget_max)`
* `workplace (C, O: company_name, job_title)` (for non-student users)

`USER` specializes into 5 disjoint partial subclasses (Assumption A1). Any given user belongs to at most one subclass. An ordinary customer is simply a base `USER` without subclass extensions.

1. **STUDENT:** Specialized customer attending an accredited university. Stores:
   * `faculty`
   * `program`
   * `study_year`
   * `student_number`
   * `term_start`, `term_end`
   * `student_verified` (boolean, audited and approved by a Moderator via R37).
2. **LANDLORD:** Property owner. Stores:
   * `tax_id (O)`
   * `business_name (O)`
3. **STAFF:** Frontline operational field agent. Stores:
   * `employee_number (U)`
   * `job_title`
   * `hire_date`
   * `working_hours (M, C: weekday, from_time, to_time)`
4. **MODERATOR:** Supervisory desk agent. Stores:
   * `moderation_level`
   * `department`
5. **ADMIN:** Technical governance administrator. Stores:
   * `admin_level`
   * `permissions (M)`

### 2.2 Universities and Campuses [Core]
* Each **UNIVERSITY** has `university_id (K)`, `name (U)`, `city`, and `website (O)`.
* Each university owns one or more **CAMPUS** entities. A campus cannot exist without its university and is identified by the university plus `campus_name (P)`. It stores `address (C: area, street)`, `latitude`, and `longitude`.
* Each student attends exactly one university (`R01`).
* Proximity between an apartment and a campus is modeled via the M:N relationship `near` (`R06`), storing `distance_km` and `travel_time_minutes`.

### 2.3 Apartments, Rooms, and Facilities [Core]
* Each **APARTMENT** represents a residential property owned by exactly one landlord (`R03`, Assumption A2). It stores:
  * `apartment_id (K)`
  * `title`
  * `description`
  * `address (C: governorate, city, area, street, building_no, floor, unit_no)`
  * `latitude`, `longitude`
  * `area_m2`
  * `bathroom_count`
  * `bedroom_count (D)`
  * `furnished` (boolean)
  * `offered_formats (M: {Entire apartment, Private room})`
  * `whole_apartment_rent (O)`
  * `deposit_amount`
  * `included_utilities (M)`
  * `min_stay_months (O)`, `max_stay_months (O)`
  * `house_rules (M, C: rule_type, rule_value)`
  * `photos (M, C: url, caption)`
  * `listing_status {Draft, Submitted, Under verification, Changes required, Published, Paused, Archived}`
  * `created_at`
* Each **ROOM** is an individual private bedroom within an apartment and cannot exist without it (`R04`, weak entity of `APARTMENT`). It is identified by the apartment plus `room_number (P)`. It stores:
  * `room_type {Private}` *(shared rooms removed)*
  * `capacity` (strictly 1)
  * `rent`
  * `size_m2`
  * `has_private_bathroom` (boolean)
  * `furnished` (boolean)
  * `description (O)`
* Each **AMENITY / FACILITY** has `amenity_id (K)`, `name (U)`, and `category`. Linked to apartments via M:N relationship `provides` (`R05`).

### 2.4 Apartment Verification [Core]
Before an apartment listing can be published, it undergoes physical inspection by field staff. Each **APARTMENT_VERIFICATION** stores:
* `verification_id (K)`
* `verification_date (O until performed)`
* `scope (M: condition, photos, facilities, rules)`
* `checked_items (M, C: item, matches_listing, note)`
* `findings (O)`
* `result {Passed, Changes required, Failed}`
* `next_check_due (O)`
Each verification covers exactly one apartment (`R07`). Field staff perform the check; only a Moderator evaluates the report to grant publication approval to `Published` (Rule B06).

### 2.5 Viewings [Core]
* A customer requests to visit an apartment through a **VIEWING_REQUEST**:
  * `viewing_id (K)`
  * `preferred_time`
  * `notes (O)`
  * `status {Requested, Being arranged, Scheduled, Completed, Cancelled, No-show}`
  * `outcome_notes (O)`
  * `created_at`
* Each viewing request is made by one customer (`R15`) and is accompanied by or linked to a rental application (`R16`).
* Scheduled visit slots are modeled as **VIEWING_APPOINTMENT** (`R17`, weak entity of `VIEWING_REQUEST`, partial key: `appointment_no`):
  * `scheduled_start`, `scheduled_end`
  * `outcome {Scheduled, Rescheduled, Completed, Cancelled, No-show}`
  * `change_reason (O)`
* Viewings never reserve rental capacity or lock calendar dates (Rule B01, A7).

### 2.6 Rental Applications and Contracts [Core]
* A customer formally applies to rent via a **RENTAL_APPLICATION**:
  * `application_id (K)`
  * `rental_format {Entire apartment, Private room}`
  * `requested_start`, `requested_end`
  * `requirements (O)`
  * `status {Submitted, Under review, Awaiting information, Offer issued, Accepted, Rejected, Withdrawn, Expired}`
  * `submitted_at`, `decided_at (O)`
  * Each application is submitted by exactly one customer (`R18`, Assumption A3) for one apartment (`R19`) and, if the format is Private room, for one room (`R20`).
* An approved application results in a **RENTAL_CONTRACT** (`R21`, 1:1):
  * `contract_id (K)`
  * `status {Draft, Awaiting confirmation, Confirmed, Active, Completed, Cancelled, Ended early}`
  * `agreed_rent`, `deposit_amount`
  * `included_utilities (M)`
  * `extra_charges (M, C: description, amount)`
  * `planned_start`, `planned_end`
  * `planned_duration_months (D)`
  * `actual_move_in (O)`, `actual_move_out (O)`
  * `confirmed_at (O)`
* **Non-Duplicative Relationships:** `RENTAL_CONTRACT` reaches tenant, apartment, and room exclusively through its linked `RENTAL_APPLICATION` (Assumption A4).
* **Offer Lifecycle Modeling:** A formal rental offer is represented directly as a `RENTAL_CONTRACT` in `Draft` or `Awaiting confirmation` status (Assumption A6).
* **Agreed Terms Snapshot:** Agreed rent and terms are frozen on the contract upon creation and cannot be retroactively affected by listing updates (Rule B02).

### 2.7 Availability Calendar [Core]
* Every apartment's availability is tracked via **CALENDAR_ENTRY** (`R08`, weak entity of `APARTMENT`, partial key: `entry_no`):
  * `entry_type {Reserved, Blocked}`
  * `start_date`, `end_date`
  * `status`
  * `reason (O, for Blocked)`
* An entry may cover a specific private bedroom (`R09`); if no room is linked, it reserves or blocks the whole apartment.
* Every confirmed/active contract is linked to at least one `Reserved` calendar entry (`R10`, Rule B08).
* Pending applications, proposals, and viewings do not reserve capacity (Assumption A7).

### 2.8 Stay-Verified Dual Reviews [Core]
All reviews inherit from the strong superclass **REVIEW**:
* `review_id (K)`
* `overall_rating`
* `comment (O)`
* `ratings (M, C: criterion, score)`
* `status {Pending, Published, Hidden}`
* `created_at`
* `reply_text (O)`, `replied_at (O)`
Each review is written by exactly one user (`R23`) and is based on exactly one confirmed contract held by that reviewer (`R24`), proving actual stay eligibility (`actual_move_in` required, Rule B04).

`REVIEW` specializes into two disjoint total subclasses:
1. **PROPERTY_REVIEW:** Evaluates physical property condition, cleanliness, facilities, noise, and listing accuracy. Linked to the target `APARTMENT` (`R25`).
2. **PERSON_REVIEW:** Evaluates interpersonal co-tenant living experience. Evaluates a specific housemate (`R26`) and links to the housemate's contract (`R27`). Requires both reviewer and reviewee to have overlapping actual stays in the same apartment (Rule B04).
* Exactly one property review and one housemate review per co-tenant is permitted per eligible stay (Assumption A8). Self-reviews are strictly forbidden.

### 2.9 Mediated Communication and System Notifications [Core]
* Customers and landlords never communicate directly (Rule B03).
* A **CONVERSATION** thread represents mediated dialogue:
  * `conversation_id (K)`
  * `conversation_type {Customer-Staff, Landlord-Staff}`
  * `subject`
  * `status {Open, Closed}`
  * `created_at`
  * Participated in by one user (`R29`) and handled by one assigned staff member (`R30`).
* Each **MESSAGE** is a weak entity of `CONVERSATION` (`R31`, partial key: `message_no`):
  * `body`, `sent_at`, `read_at (O)`, `attachments (M, O)`
  * Sent by exactly one user (`R32`).
* Each **NOTIFICATION** informs a user of system events (`R33`):
  * `notification_id (K)`, `notification_type`, `title`, `body`, `created_at`, `read_at (O)`
  * Uses descriptive pointers `related_type` and `related_id` instead of foreign keys to prevent schema bloat (Assumption A9).

### 2.10 Operational Staff Assignments [Core]
* Every unit of frontline work is modeled as a **STAFF_ASSIGNMENT**:
  * `assignment_id (K)`
  * `task_type {Verification, Viewing, Proposal check, Application, Extension, Maintenance}`
  * `scheduled_start (O)`, `scheduled_end (O)`
  * `work_status {Assigned, In progress, Completed, Handed over, Cancelled}`
  * `assigned_at`, `notes (O)`
* Dispatched by a Moderator (`R35`) to a Staff member (`R34`). Staff may also accept tasks from the queue.
* Concerns exactly one polymorphic work item (`R36`, Assumption A10).

### 2.11 Housing-Wanted Posts and Landlord Proposals [Stage 2]
* A customer publishes a **HOUSING_WANTED_POST** (`R11`):
  * `post_id (K)`
  * `desired_location (C: governorate, city, area)`
  * `desired_format {Entire apartment, Private room}`
  * `budget_min`, `budget_max`
  * `desired_start`, `desired_end`
  * `duration_months (D)`
  * `housemate_preferences (C)`
  * `notes (O)`
  * `status {Open, Paused, Fulfilled, Expired, Withdrawn}`
  * `created_at`, `expires_at`
* A landlord submits an **ACCOMMODATION_PROPOSAL** (`R12`) answering a post (`R13`):
  * `proposal_id (K)`
  * `proposed_rent`
  * `message (O)`
  * `status {Submitted, Under staff check, Relayed, Interested, Declined, Withdrawn}`
  * `submitted_at`
  * Offers an apartment or private room (`R14`). Relayed to customer via staff mediation.

### 2.12 Extension Requests [Stage 2]
* An active tenant requests a prolonged stay via an **EXTENSION_REQUEST** (`R22`):
  * `extension_id (K)`
  * `current_end_date`, `requested_end_date`
  * `proposed_rent (O)`
  * `status {Submitted, Under review, Awaiting agreement, Approved, Rejected, Withdrawn, Expired}`
  * `submitted_at`, `decided_at (O)`
* Approved extensions update the contract end date and continuous calendar entries (Rule B07).

### 2.13 Maintenance Requests [Stage 2]
* An active tenant reports property or appliance issues via a **MAINTENANCE_REQUEST** (`R28`):
  * `request_id (K)`
  * `category`, `description`
  * `affected_area {Room, Kitchen, Bathroom, Living area, Other}`
  * `photos (M)`
  * `takes_out_of_service` (boolean)
  * `status {Submitted, Under review, Awaiting authorization, Forwarded, Scheduled, In progress, Completed, Cancelled}`
  * `created_at`, `completed_at (O)`
  * `reopen_count`
* Tracked through assigned field staff under supervisory Moderator authorization.

---

## 3. Business Rules Not Visible in the Diagram

| ID | Rule Name | Formal Specification & Operational Enforcement |
| :---: | :--- | :--- |
| **B01** | Availability & Mutual Exclusion | Reserved calendar entries of one apartment must not conflict on overlapping dates. An exclusive whole-apartment booking prevents any room bookings for that duration. A booked private room prevents an exclusive whole-apartment booking for overlapping dates. A room cannot be double-booked (shared rooms removed). Viewings and proposals never reserve capacity. |
| **B02** | Preservation of Agreed Terms | Agreed rental terms (rent, deposit, utilities) are snapshot directly onto `RENTAL_CONTRACT` upon creation. Subsequent modifications to the listing or room attributes never retroactively alter existing contracts. |
| **B03** | Staff-Mediated Interaction | No direct communication channel or contact data exchange exists between customers and landlords. All messages, negotiation offers, and viewing requests pass exclusively through assigned `STAFF`. |
| **B04** | Stay-Verified Housemate Reviews | A Property Review requires a reviewer contract for that property with a recorded `actual_move_in`. A Person Review evaluates a co-tenant (housemate) and requires both participants to have overlapping actual stay intervals in the same apartment. Self-reviews are strictly forbidden. |
| **B05** | Format Consistency | A room specification is mandatory when the rental format is `Private room`, and the room must belong to the referenced apartment. Landlords can only propose apartments they legally own. |
| **B06** | Role Boundaries & Publication Authority | Only Customers can publish housing posts, request viewings, and apply for leases. Only Landlords can submit listings and proposals. Field Staff perform physical inspections, but only Moderators (or Admins) can approve a listing from `Under verification` to `Published`. |
| **B07** | Extension Verification | An extension request does not alter calendar availability until formally approved. Approved extensions update calendar entries preserving continuous tenancy. |
| **B08** | Contract-Calendar Binding | Every `Confirmed` or `Active` contract must be associated with at least one `Reserved` calendar entry spanning its agreed occupancy dates. |
| **B09** | Account Lifecycle & Data Integrity | Physical hard deletes are enforced for user accounts; cascade deletion walks through owned profiles and student records. Published reviews set author/target to null (`User deleted`) to preserve historical integrity. |

---

## 4. Registers for Extraction

### 4.1 Entity Register (28 Confirmed Entities)
| Entity Type | Structural Class | Identifier / Primary Key | Implementation Tier |
| :--- | :--- | :--- | :---: |
| **USER** | Strong Superclass | `user_id` | Core |
| **STUDENT** | Subclass of USER | `user_id` (inherited) | Core |
| **LANDLORD** | Subclass of USER | `user_id` (inherited) | Core |
| **STAFF** | Subclass of USER | `user_id` (inherited) | Core |
| **MODERATOR** | Subclass of USER | `user_id` (inherited) | Core |
| **ADMIN** | Subclass of USER | `user_id` (inherited) | Core |
| **UNIVERSITY** | Strong | `university_id` | Core |
| **CAMPUS** | Weak of UNIVERSITY | `campus_name` (partial) | Core |
| **APARTMENT** | Strong | `apartment_id` | Core |
| **ROOM** | Weak of APARTMENT | `room_number` (partial) | Core |
| **AMENITY** | Strong | `amenity_id` | Core |
| **APARTMENT_VERIFICATION** | Strong | `verification_id` | Core |
| **VIEWING_REQUEST** | Strong | `viewing_id` | Core |
| **VIEWING_APPOINTMENT** | Weak of VIEWING_REQUEST | `appointment_no` (partial) | Core |
| **RENTAL_APPLICATION** | Strong | `application_id` | Core |
| **RENTAL_CONTRACT** | Strong | `contract_id` | Core |
| **CALENDAR_ENTRY** | Weak of APARTMENT | `entry_no` (partial) | Core |
| **REVIEW** | Strong Superclass | `review_id` | Core |
| **PROPERTY_REVIEW** | Subclass of REVIEW | `review_id` (inherited) | Core |
| **PERSON_REVIEW** | Subclass of REVIEW | `review_id` (inherited) | Core |
| **CONVERSATION** | Strong | `conversation_id` | Core |
| **MESSAGE** | Weak of CONVERSATION | `message_no` (partial) | Core |
| **NOTIFICATION** | Strong | `notification_id` | Core |
| **STAFF_ASSIGNMENT** | Strong | `assignment_id` | Core |
| **HOUSING_WANTED_POST** | Strong | `post_id` | Stage 2 |
| **ACCOMMODATION_PROPOSAL** | Strong | `proposal_id` | Stage 2 |
| **EXTENSION_REQUEST** | Strong | `extension_id` | Stage 2 |
| **MAINTENANCE_REQUEST** | Strong | `request_id` | Stage 2 |

### 4.2 Relationship Register (R01 – R37)
| ID | Action / Verb | Entities | Ratio | Participation (min,max) | Operational Real-World Meaning |
| :---: | :--- | :--- | :---: | :--- | :--- |
| **R01** | attends | STUDENT, UNIVERSITY | N:1 | STUDENT (1,1); UNIVERSITY (0,N) | Associates a verified student with their educational institution. |
| **R02** | has campus* | UNIVERSITY, CAMPUS | 1:N | UNIVERSITY (1,N); CAMPUS (1,1) | Identifies distinct physical campuses belonging to a university. |
| **R03** | owns | LANDLORD, APARTMENT | 1:N | LANDLORD (0,N); APARTMENT (1,1) | Tracks legal ownership of an apartment by exactly one registered landlord. |
| **R04** | has room* | APARTMENT, ROOM | 1:N | APARTMENT (1,N); ROOM (1,1) | Identifies private bedrooms composing an apartment. |
| **R05** | provides | APARTMENT, FACILITY | M:N | APARTMENT (0,N); FACILITY (0,N) | Specifies amenities and appliances available within an apartment. |
| **R06** | near | APARTMENT, CAMPUS | M:N | APARTMENT (0,N); CAMPUS (0,N) | Quantifies proximity (`distance_km`, `travel_time_minutes`) between apartment and campus. |
| **R07** | is verified by | APARTMENT, APARTMENT_VERIFICATION | 1:N | APARTMENT (0,N); VERIFICATION (1,1) | Logs physical inspections performed on an apartment over time. |
| **R08** | scheduled on | APARTMENT, CALENDAR_ENTRY | 1:N | APARTMENT (0,N); ENTRY (1,1) | Connects time allocations to an apartment's availability calendar. |
| **R09** | covers | CALENDAR_ENTRY, ROOM | N:1 | ENTRY (0,1); ROOM (0,N) | Restricts calendar allocation to a specific private bedroom when not for whole unit. |
| **R10** | reserves | RENTAL_CONTRACT, CALENDAR_ENTRY | 1:N | CONTRACT (0,N); ENTRY (0,1) | Links a confirmed contract to its reserved calendar periods. |
| **R11** | publishes | USER (Customer), HOUSING_WANTED_POST | 1:N | USER (0,N); POST (1,1) | Links a seeker to their active housing requirement posts. |
| **R12** | submits | LANDLORD, ACCOMMODATION_PROPOSAL | 1:N | LANDLORD (0,N); PROPOSAL (1,1) | Tracks landlord offers responding to housing-wanted posts. |
| **R13** | answers | HOUSING_WANTED_POST, ACCOMMODATION_PROPOSAL | 1:N | POST (0,N); PROPOSAL (1,1) | Associates proposals directly with the housing-wanted post they target. |
| **R14** | offers a listing | ACCOMMODATION_PROPOSAL, LISTING / APARTMENT | 1:1 | PROPOSAL (1,1); LISTING (0,N) | Identifies specific property offered in a landlord's proposal. |
| **R15** | requests viewing | USER (Customer), VIEWING_REQUEST | 1:N | USER (0,N); VIEWING (1,1) | Tracks which customer filed a property viewing request. |
| **R16** | accompanied with | VIEWING_REQUEST, RENTAL_APPLICATION | N:1 | VIEWING (1,1); APPLICATION (0,N) | Identifies target property/application for an on-site viewing. |
| **R17** | scheduled as* | VIEWING_REQUEST, VIEWING_APPOINTMENT | 1:N | VIEWING (0,N); APPOINTMENT (1,1) | Links viewing requests to scheduled appointment slots. |
| **R18** | submits | USER (Customer), RENTAL_APPLICATION | 1:N | USER (0,N); APPLICATION (1,1) | Connects an applicant to their submitted rental applications. |
| **R19** | applies for apartment | RENTAL_APPLICATION, APARTMENT | N:1 | APPLICATION (1,1); APARTMENT (0,N) | Identifies property targeted in a rental application. |
| **R20** | applies for room | RENTAL_APPLICATION, ROOM | N:1 | APPLICATION (0,1); ROOM (0,N) | Identifies specific private room requested in a rental application. |
| **R21** | results in | RENTAL_APPLICATION, RENTAL_CONTRACT | 1:1 | APPLICATION (0,1); CONTRACT (1,1) | Connects an approved application to its resulting rental contract. |
| **R22** | extended by | RENTAL_CONTRACT, EXTENSION_REQUEST | 1:N | CONTRACT (0,N); EXTENSION (1,1) | Logs extension requests submitted against an ongoing rental contract. |
| **R23** | writes | USER, REVIEW | 1:N | USER (0,N); REVIEW (1,1) | Identifies tenant authoring a verified stay review. |
| **R24** | based on | REVIEW, RENTAL_CONTRACT | N:1 | REVIEW (1,1); CONTRACT (0,N) | Binds a review to reviewer's contract establishing stay eligibility. |
| **R25** | is about property | PROPERTY_REVIEW, APARTMENT | N:1 | REVIEW (1,1); APARTMENT (0,N) | Identifies apartment evaluated in a property review. |
| **R26** | is about person | PERSON_REVIEW, USER | N:1 | REVIEW (1,1); USER (0,N) | Identifies specific housemate evaluated in a person review. |
| **R27** | is about stay | PERSON_REVIEW, RENTAL_CONTRACT | N:1 | REVIEW (1,1); CONTRACT (0,N) | Identifies target housemate's contract confirming overlapping stay. |
| **R28** | raises | RENTAL_CONTRACT, MAINTENANCE_REQUEST | 1:N | CONTRACT (0,N); REQUEST (1,1) | Tracks maintenance issues filed under an active rental contract. |
| **R29** | takes part in | USER, CONVERSATION | 1:N | USER (0,N); CONVERSATION (1,1) | Connects customer or landlord to a staff-mediated dialogue thread. |
| **R30** | handled by | STAFF, CONVERSATION | 1:N | STAFF (0,N); CONVERSATION (1,1) | Assigns staff member to moderate and handle conversation thread. |
| **R31** | contains* | CONVERSATION, MESSAGE | 1:N | CONVERSATION (1,N); MESSAGE (1,1) | Composes messages within a conversation (identifying relationship). |
| **R32** | sends | USER, MESSAGE | 1:N | USER (0,N); MESSAGE (1,1) | Identifies exact user authoring an individual message. |
| **R33** | receives | USER, NOTIFICATION | 1:N | USER (0,N); NOTIFICATION (1,1) | Delivers automated system alerts to designated user. |
| **R34** | performs | STAFF, STAFF_ASSIGNMENT | 1:N | STAFF (0,N); ASSIGNMENT (1,1) | Assigns operational task to a responsible field staff member. |
| **R35** | assigns | MODERATOR, STAFF_ASSIGNMENT | 1:N | MODERATOR (0,N); ASSIGNMENT (0,1) | Tracks supervisory dispatch of staff assignments by a Moderator. |
| **R36** | concerns | STAFF_ASSIGNMENT, WORK_ITEM (Polymorphic) | N:1 | ASSIGNMENT (1,1); ITEM (0,N) | Binds assignment to target work task (verification, viewing, etc.). |
| **R37** | verifies student | MODERATOR, STUDENT | 1:N | MODERATOR (0,N); STUDENT (0,1) | Tracks which moderator reviewed and approved student enrollment status. |

---

## 5. Formal Assumptions Register

| ID | Formal Assumption Description | Addressed Design Decision / Architectural Rationale |
| :---: | :--- | :--- |
| **A1** | **Specialization Hierarchy:** `USER` specializes into `STUDENT`, `LANDLORD`, `STAFF`, `MODERATOR`, and `ADMIN` as 5 disjoint partial subclasses. An ordinary customer is simply a base `USER` without subclass extensions. | Resolves D01: Separates frontline field operations (`STAFF`), supervisory governance (`MODERATOR`), and technical administration (`ADMIN`). |
| **A2** | **Single Ownership:** Each apartment is owned by exactly one landlord. Joint/corporate ownership is represented through a single landlord account. | Resolves D05: Eliminates conflicting ownership permissions and simplifies listing governance. |
| **A3** | **Single Applicant per Agreement:** Each rental application and contract names exactly one primary tenant. Group rentals are handled by multiple individual agreements. | Resolves D04: Clarifies individual legal liability and stay-based review eligibility. |
| **A4** | **Non-Duplicative Contract Relationships:** `RENTAL_CONTRACT` reaches tenant, apartment, and room exclusively through its linked `RENTAL_APPLICATION`. | Resolves TA Pitfall: Avoids redundant relationships (`A->B`, `B->C`, `A->C`) and guarantees referential consistency. |
| **A6** | **Offer Lifecycle Modeling:** A formal rental offer is represented directly as a `RENTAL_CONTRACT` in `Draft` or `Awaiting confirmation` status, avoiding a redundant `OFFER` entity. | Resolves D05/D06: Streamlines workflow transitions from application to confirmed agreement. |
| **A7** | **Calendar Structure:** Only `Reserved` (contracts) and `Blocked` (owner/maintenance) create calendar entries. Pending applications and viewings do not create calendar locks. | Resolves D06: Prevents denial-of-service availability locking by unconfirmed applicants. |
| **A8** | **Review Cardinality Restriction:** Exactly one property review and one housemate review per co-tenant is permitted per eligible stay. | Resolves D08/D09: Prevents review spamming while ensuring comprehensive feedback. |
| **A9** | **Descriptive Notification Pointers:** `NOTIFICATION` references target entities via descriptive fields (`related_type`, `related_id`) rather than dozens of nullable foreign key relationships. | Resolves Schema Bloat: Keeps notification dispatch clean, unified, and decoupled. |
| **A10** | **Moderator-Dispatched Staff Work Items:** `STAFF_ASSIGNMENT` is dispatched by a Moderator to a Staff member, concerning a polymorphic work task. | Resolves Operational Dispatch: Models staff task queues and supervisory oversight uniformly. |
