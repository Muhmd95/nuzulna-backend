# Apartment Rental Platform — Project Concept and Scope

**Platform Name:** Nuzulna  
**Version:** 1.0 — Approved Scope Alignment  
**Updated:** November 2026 (Phase 1 ERD Report Alignment)  
**Initial Market:** Egypt  
**Course:** Introduction to Database Systems (SEM) — Team Number: 9  

---

## 1. Purpose of this Document

This document defines the product concept, user roles, operational workflows, entity modeling, and core business rules for the **Nuzulna Apartment Rental Platform**. It is fully aligned with the approved **ER Diagram Report (Team 9, November 2026)** and the final conceptual entity-relationship architecture.

### Confirmed Scope Directives
1. **Strictly Two Rental Formats (Entire Apartment & Private Room):** The system exclusively supports whole-apartment leases and private single-occupant bedrooms in shared apartments. *Shared rooms (renting individual beds/places within a multi-occupant bedroom) have been completely removed from the project scope.*
2. **Unified Specialization Hierarchy with Operational Split:** Platform participants are modeled via a disjoint partial specialization of `USER` into `STUDENT`, `LANDLORD`, `STAFF`, `MODERATOR`, and `ADMIN`. Frontline field operations (`STAFF`) and supervisory dispatch/approval (`MODERATOR`) are distinctly decoupled.
3. **Strict Staff Mediation:** Customers and landlords never interact directly. All inquiries, proposals, viewings, negotiations, and maintenance tracking pass through assigned staff.
4. **Resolution of Open Decisions:** All previously open decisions (D01 through D16) are formally resolved via documented architectural assumptions (A1–A10) and business restrictions (B01–B09).

---

## 2. Project Overview

Nuzulna is a managed, staff-mediated apartment rental platform designed to address systemic friction in the Egyptian residential rental market. It primarily serves university students studying away from home and young professionals seeking dependable accommodation and verified housemates.

Rather than functioning as an unmonitored classifieds board, Nuzulna operates an end-to-end managed workflow:
* **Field Verification:** Frontline staff physically visit properties to verify furnishing, safety, and listing accuracy.
* **Supervisory Governance:** Operational moderators review inspection reports, approve listing publications, verify student credentials, and audit stay reviews.
* **Stay-Verified Dual Feedback:** Separate reviews for properties and co-tenants (housemates), strictly requiring recorded overlapping stays under confirmed rental contracts.
* **Campus-Oriented Proximity:** Students discover accommodation and compatible housemates based on university and campus proximity.
* **Bidirectional Discovery:** Accommodation seekers can search listings directly or publish Housing-Wanted Posts that landlords answer with tailored proposals relayed through staff.
* **Conflict-Free Dynamic Calendars:** Calendar entries guarantee mutual exclusion between whole-apartment leases and private-room leases for overlapping dates.

---

## 3. Problem and Product Value

| Structural Market Challenge | Nuzulna Value Proposition | Operational Implementation |
| :--- | :--- | :--- |
| **Listing Inaccuracies & False Ads** | High-fidelity verified listings | Mandatory on-site staff verification (`APARTMENT_VERIFICATION`) audited and approved by Moderators. |
| **Unmediated Landlord Conflicts** | Accountable, recorded agreements | Strict staff mediation for all messaging, offers, viewings, and maintenance coordination. |
| **Rental Format Ambiguity** | Transparent leasing boundaries | Strict distinction between Entire Apartment leases and Private Bedroom leases in shared flats. |
| **Incompatible Housemate Living** | Lifestyle-aligned co-tenant discovery | Comprehensive living preference matching and university/faculty-oriented filters. |
| **Fake Promotional Reviews** | Stay-verified authentic feedback | Dual review system (`PROPERTY_REVIEW` and `PERSON_REVIEW`) anchored to verified contract occupancy. |
| **Double-Booking & Availability Clashes** | Guaranteed conflict-free booking | Dynamic calendar system enforcing mutual exclusion between whole-unit and private-room bookings. |

---

## 4. Users and Responsibilities

Platform participants inherit identity, credentials, contact channels, and living habit preferences from the strong superclass `USER`. Subclasses form a **disjoint partial specialization**: any given user belongs to at most one subclass. A user who specializes in none is an ordinary **Customer**.

```
                         +-----------------------+
                         |         USER          |
                         |  (Ordinary Customer)  |
                         +-----------+-----------+
                                     |
               +---------------------+---------------------+
               |                     |                     |
     (d, partial specialization)     |                     |
               |                     |                     |
     +---------+---------+ +---------+---------+ +---------+---------+
     |      STUDENT      | |     LANDLORD      | |       STAFF       |
     +-------------------+ +-------------------+ +-------------------+
               |                                           |
     +---------+---------+                       +---------+---------+
     |     MODERATOR     |                       |       ADMIN       |
     +-------------------+                       +-------------------+
```

### 4.1 Role Definitions
* **Customer (Base USER):** Registered accommodation seeker or tenant. Searches listings, publishes housing-wanted posts, requests viewings, submits rental applications, manages active stays, requests extensions, reports maintenance issues, and writes stay-verified reviews.
* **Student (`STUDENT` Subclass):** Specialized customer affiliated with an accredited university. Enjoys all customer capabilities plus campus-proximity discovery, student-to-student housemate matching, and verified student badges.
* **Landlord (`LANDLORD` Subclass):** Legal property owner. Submits apartment listings, coordinates physical verification with staff, answers housing-wanted posts with proposals via staff, and monitors property occupancy dashboards.
* **Staff (`STAFF` Subclass):** Frontline field operations agent. Conducts on-site property inspections, accompanies customers on viewings, mediates landlord-customer messages, and inspects reported maintenance issues.
* **Moderator (`MODERATOR` Subclass):** Desk-based operational supervisor. Dispatches tasks to field staff, audits verification reports to approve listings for publication, verifies student enrollment credentials, and moderates stay reviews.
* **Admin (`ADMIN` Subclass):** Technical platform administrator. Manages user account lifecycles, configures system-wide settings, audits platform activity logs, and reviews platform analytics.

### 4.2 Role & Privileges Matrix
| Functional Capability | Customer | Student | Landlord | Staff | Moderator | Admin |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Profile & Living Preferences** | Full | Full | Full | Full | Full | Full |
| **Accommodation & Housemate Search** | Full | Full (Campus) | View Only | Operational | Full | Full |
| **Publish Housing-Wanted Posts** | Full | Full | No | Mediate | Review | Manage |
| **Submit Apartment Listings** | No | No | Full | Assist | Review | Manage |
| **Physical Property Verification** | No | No | Cooperate | Perform | Review Report | Oversee |
| **Request Property Viewings** | Full | Full | Coordinate | Accompany | Dispatch | Oversee |
| **Verify Student Enrollment Status** | No | Self-Submit | No | No | Full (Approve) | Full |
| **Submit Rental Application** | Full | Full | Review/Decide | Coordinate | Monitor | Override |
| **Confirm Contract & Reserve Capacity** | Acknowledge | Acknowledge | Accept/Decline | Draft/Manage | Supervise | Manage |
| **Request Rental Extension** | Full | Full | Approve/Reject | Coordinate | Supervise | Override |
| **Report Maintenance Issue** | Full | Full | View Owned | Forward/Track | Authorize | Manage |
| **Submit Stay-Verified Reviews** | Eligible Stays | Eligible Stays | No | Report | Moderate/Hide | Manage |
| **Dispatch Staff Assignments** | No | No | No | Self/Accept | Full (Assign) | Full |
| **Platform Dashboards & Analytics** | No | No | Apartment Dash | Staff Dash | Moderator Dash | Full Dash |

---

## 5. Accommodation and Rental Formats

### 5.1 Supported Formats
The platform strictly supports two rental models:
1. **Entire Apartment:** Exclusive lease of the complete residential unit. An active whole-apartment lease blocks the entire apartment and all contained rooms.
2. **Private Room in a Shared Apartment:** Exclusive lease of a private bedroom (`ROOM`, capacity = 1) with shared access to common areas (kitchen, bathrooms, living spaces).

*(Shared-room rentals and multi-occupancy per bedroom have been completely removed from scope).*

### 5.2 Property & Room Information
* **Apartment Attributes:** Title, description, composite address (governorate, city, area, street, building_no, floor, unit_no), latitude, longitude, area_m2, bathroom_count, derived bedroom_count, furnished status, offered_formats (`{Entire apartment, Private room}`), whole_apartment_rent, deposit_amount, included utilities, min/max stay months, composite house rules (rule_type, rule_value), composite photos (url, caption), listing_status, and created_at.
* **Room Attributes:** A weak entity of `APARTMENT` identified by `room_number`. Attributes include room_type (`Private`), capacity (strictly 1), rent, size_m2, has_private_bathroom, furnished status, and optional description.

### 5.3 Availability & Mutual Exclusion (Rule B01)
* An exclusive whole-apartment booking prevents any room bookings for overlapping dates.
* An active or confirmed private-room booking prevents an exclusive whole-apartment lease for overlapping dates.
* A room cannot be double-booked.
* Viewings and proposals never reserve capacity.

---

## 6. Listing Publication and Property Verification

### 6.1 Listing Lifecycle Workflow
```
[Draft] ---> [Submitted] ---> [Under Verification] ---> [Published]
                                     |                     ^
                                     v                     |
                           [Changes Required] -------------+
```

1. **Submission:** The landlord drafts and submits property specifications, pricing, amenities, and photos.
2. **Task Dispatch:** A Moderator creates a `STAFF_ASSIGNMENT` delegating the verification to a field Staff member.
3. **Physical Inspection:** Staff visits the property, checks features against the listing, and records an `APARTMENT_VERIFICATION` record (inspection date, checked items, findings, result: `Passed`, `Changes required`, `Failed`).
4. **Moderator Review & Publication:** The field staff cannot publish the listing directly. Only an operational Moderator (or Admin) evaluates the inspection report and approves the status transition to `Published` (Rule B06).

---

## 7. Search, Discovery, and Student Features

### 7.1 Search Capabilities
Users search available accommodation using multi-dimensional filters:
* Rental format (Entire apartment vs. Private room)
* Location, budget range, and desired stay dates
* Furnishing, private bathroom, and facility amenities
* Household rules and compatibility preferences

### 7.2 University & Campus-Focused Discovery
* `UNIVERSITY` represents accredited educational institutions.
* `CAMPUS` is modeled as a weak entity of `UNIVERSITY` (partial key: `campus_name`), storing geographic coordinates (`latitude`, `longitude`) and physical address.
* Proximity between apartments and student campuses is modeled via the M:N relationship `near`, explicitly quantifying `distance_km` and `travel_time_minutes` (Rule A4).
* Students discover housing filtered by proximity to their specific campus and identify housemates enrolled at the same university or faculty.
* Student credentials (`faculty`, `program`, `study_year`, `student_number`, term dates) are self-submitted and audited/approved by Moderators (Relationship R37).

---

## 8. Housemate Discovery and Matching

Accommodation seekers searching for private rooms in shared apartments can discover compatible housemates before or during application:
* **Living Habits Compatibility:** Evaluates alignment across smoking policy, quiet hours, daily schedule, cleanliness standards, visitor policies, and pets.
* **Academic & Professional Context:** Connects students attending the same university or faculty, or young professionals with aligned work contexts.
* **Household Transparency:** Prospective tenants can review existing occupants of an apartment (where permitted) and read past stay-verified housemate reviews.

---

## 9. Bidirectional Discovery: Housing-Wanted Posts & Proposals

To maximize market liquidity, Nuzulna supports bidirectional discovery:
1. **Housing-Wanted Post:** A customer publishes a `HOUSING_WANTED_POST` detailing desired location, format (`Entire apartment` or `Private room`), budget range, desired dates, duration, housemate preferences, and preferred university.
2. **Landlord Proposal:** Landlords review open posts and submit an `ACCOMMODATION_PROPOSAL` offering an apartment or a specific private room with proposed rent and a note.
3. **Staff Relay:** The proposal is reviewed and relayed to the customer by assigned staff. Direct customer-landlord contact remains strictly prohibited.
4. **Application:** An interested customer proceeds to submit a standard `RENTAL_APPLICATION`.

---

## 10. Staff-Mediated Communication & Notifications

### 10.1 Communication Flow
* Customers and landlords never communicate directly (Rule B03).
* All messaging occurs within `CONVERSATION` threads mediated by assigned `STAFF`:
  - `Customer-Staff` conversations
  - `Landlord-Staff` conversations
* Each `MESSAGE` is a weak entity of `CONVERSATION` (partial key: `message_no`), recording sender, body, timestamp, read status, and optional attachments.
* Conversations may link to an apartment or an active work request.

### 10.2 System Notifications
Automated alerts are tracked via `NOTIFICATION` entities sent to users for viewing updates, appointments, contract status, extension decisions, maintenance progress, and review eligibility. Descriptive pointers (`related_type`, `related_id`) decouple notifications from individual entity foreign keys (Rule A9).

---

## 11. Property Viewings

* **Viewing Request:** A customer submits a `VIEWING_REQUEST` for an apartment (optionally a private room), specifying preferred visit times. A viewing request is accompanied by or linked to a rental application (Relationship R16).
* **Viewing Appointment:** The agreed visit slot is modeled as `VIEWING_APPOINTMENT` (weak entity of `VIEWING_REQUEST`, partial key: `appointment_no`).
* **Field Accompaniment:** Staff accompany the customer on the visit.
* **Capacity Rule:** Viewings schedule property access but **never reserve rental capacity or lock calendar dates** (Rule B01, A7).

---

## 12. Rental Applications, Offers, and Contracts

```
[RENTAL_APPLICATION]  ===(R21: results in 1:1)===>  [RENTAL_CONTRACT]
```

### 12.1 Rental Application
A customer formally petitions to lease an apartment or private room via `RENTAL_APPLICATION`. It specifies requested dates, rental format, and special requirements. Each application names exactly one primary applicant (Rule A3).

### 12.2 Offer Lifecycle Modeling (Rule A6)
To avoid a redundant `OFFER` entity, a formal rental offer is represented directly as a `RENTAL_CONTRACT` in `Draft` or `Awaiting confirmation` status.

### 12.3 Rental Contract & Agreed Terms Snapshot (Rule B02, A4)
* An accepted application results in a binding `RENTAL_CONTRACT`.
* To prevent redundant database cycles, `RENTAL_CONTRACT` reaches the tenant, apartment, and room exclusively through its linked `RENTAL_APPLICATION` (Rule A4).
* Agreed rental terms (rent, deposit, included utilities, extra charges) are snapshot directly onto `RENTAL_CONTRACT`. Subsequent updates to the listing or room never alter an existing contract (Rule B02).
* Planned contract dates (`planned_start`, `planned_end`) are maintained separately from actual occupancy dates (`actual_move_in`, `actual_move_out`).

---

## 13. Dynamic Availability Calendar

Every apartment possesses an availability calendar composed of `CALENDAR_ENTRY` records (weak entity of `APARTMENT`, partial key: `entry_no`):
* **Entry Types:**
  - `Reserved`: Committed by an approved/active `RENTAL_CONTRACT` (Relationship R10, Rule B08).
  - `Blocked`: Temporarily unavailable due to landlord owner-use or maintenance repairs.
* **Room-Level Allocation:** If an entry specifies a `ROOM`, the reservation applies to that private bedroom. If no room is specified, it reserves or blocks the entire apartment.
* **No Unconfirmed Locks:** Pending applications, proposals, and viewing appointments never create calendar locks (Rule A7).

---

## 14. Rental Extensions

* An active tenant may petition to extend their stay by submitting an `EXTENSION_REQUEST` linked to their active `RENTAL_CONTRACT`.
* Staff evaluate availability against future calendar entries.
* The landlord reviews and decides the request via staff mediation.
* Upon formal approval by the landlord and supervisor, the contract end date and corresponding `CALENDAR_ENTRY` are updated to preserve continuous tenancy (Rule B07).

---

## 15. Stay-Verified Dual Reviews

Nuzulna enforces a strict, stay-verified feedback architecture modeled via the `REVIEW` superclass and two disjoint subclasses:

```
                         +-----------------------+
                         |        REVIEW         |
                         +-----------+-----------+
                                     |
                         (d, total specialization)
                                     |
               +---------------------+---------------------+
               |                                           |
     +---------+---------+                       +---------+---------+
     |  PROPERTY_REVIEW  |                       |   PERSON_REVIEW   |
     +-------------------+                       +-------------------+
```

### 15.1 Review Types & Eligibility (Rule B04, A8)
1. **PROPERTY_REVIEW:** Evaluates the physical apartment or room (condition, listing accuracy, facilities, noise). Requires the reviewer to hold a confirmed contract for that apartment with a recorded `actual_move_in`.
2. **PERSON_REVIEW:** Evaluates a co-tenant (housemate) who shared the apartment. Requires both the reviewer and the reviewed co-tenant to have recorded overlapping actual stay intervals (`actual_move_in` to `actual_move_out`) in the same apartment.
3. **Cardinality & Anti-Abuse:**
   - Exactly one property review and one housemate review per co-tenant is permitted per eligible stay (Rule A8).
   - Self-reviews are strictly forbidden.
   - Contracts with no actual occupancy (`actual_move_in` is null) yield zero review eligibility.

---

## 16. Maintenance Requests

* An active tenant reports an appliance failure or property damage through a `MAINTENANCE_REQUEST` raised under their active `RENTAL_CONTRACT`.
* Attributes include issue category, description, affected area (`Room`, `Kitchen`, `Bathroom`, `Living area`, `Other`), photos, whether the issue takes the accommodation out of service, and reopen count.
* Staff inspect the issue on-site if required, coordinate landlord authorization, and track resolution through the platform under Moderator oversight.

---

## 17. Operational Staff Assignments & Dispatch

* Every unit of frontline operational work is modeled as a `STAFF_ASSIGNMENT` (task_type: `Verification`, `Viewing`, `Proposal check`, `Application`, `Extension`, `Maintenance`).
* **Supervisory Dispatch:** An operational Moderator assigns tasks to field Staff (Relationship R35), or Staff claim tasks from the operational queue (Relationship R34).
* **Polymorphic Work Item Link:** An assignment concerns exactly one target work item (Relationship R36) via an exclusive polymorphic reference.

---

## 18. Activity Dashboards

* **Landlord Dashboard:** Displays owned property occupancy, pending rental applications, active contracts, and scheduled viewings.
* **Staff Dashboard:** Displays assigned verification visits, scheduled accompanied viewings, active mediated conversation threads, and pending maintenance inspections.
* **Moderator Dashboard:** Provides platform-wide operational oversight: staff task assignment queues, pending property verification reports awaiting publication approval, student enrollment verification submissions, and review moderation queues.
* **Admin Dashboard:** Platform governance dashboard for user account administration, system parameters, audit trails, and aggregate analytics.

---

## 19. Complete Entity Register (28 Entities)

| Entity Name | Class / Identifier | Tier | Domain Purpose |
| :--- | :--- | :---: | :--- |
| **USER** | Strong Superclass (Key: `user_id`) | Core | Base registered individual holding primary identity, credentials, and living preferences. |
| **STUDENT** | Subclass of USER (Key: `user_id`) | Core | University student capturing faculty, program, study year, student number, and term dates. |
| **LANDLORD** | Subclass of USER (Key: `user_id`) | Core | Legal property owner listing residential units and coordinating leases. |
| **STAFF** | Subclass of USER (Key: `user_id`) | Core | Frontline field operational agent conducting inspections, accompanying viewings, and mediating chat. |
| **MODERATOR** | Subclass of USER (Key: `user_id`) | Core | Desk supervisor dispatching staff, approving listing publications, verifying students, and auditing reviews. |
| **ADMIN** | Subclass of USER (Key: `user_id`) | Core | Platform governance administrator managing users, global parameters, and system audits. |
| **UNIVERSITY** | Strong (Key: `university_id`) | Core | Accredited higher education institution referenced in student profiles and discovery. |
| **CAMPUS** | Weak of UNIVERSITY (Partial: `campus_name`) | Core | Physical university branch storing geographic coordinates for apartment proximity. |
| **APARTMENT** | Strong (Key: `apartment_id`) | Core | Residential property offered as an entire apartment lease or private rooms. |
| **ROOM** | Weak of APARTMENT (Partial: `room_number`) | Core | Private bedroom within a shared apartment leased exclusively to one tenant. |
| **AMENITY** | Strong (Key: `amenity_id`) | Core | Standardized physical facility or appliance provided by an apartment. |
| **APARTMENT_VERIFICATION** | Strong (Key: `verification_id`) | Core | On-site physical property inspection performed by field staff prior to listing publication. |
| **VIEWING_REQUEST** | Strong (Key: `viewing_id`) | Core | Customer formal request to visit and inspect a prospective property. |
| **VIEWING_APPOINTMENT** | Weak of VIEWING_REQUEST (Partial: `appointment_no`) | Core | Scheduled calendar visit slot agreed upon by customer, landlord, and staff. |
| **RENTAL_APPLICATION** | Strong (Key: `application_id`) | Core | Applicant's formal submission requesting to lease an entire apartment or private room. |
| **RENTAL_CONTRACT** | Strong (Key: `contract_id`) | Core | Binding rental agreement between landlord and tenant capturing agreed terms and stay occupancy. |
| **CALENDAR_ENTRY** | Weak of APARTMENT (Partial: `entry_no`) | Core | Discrete time allocation on an apartment or room calendar (`Reserved` or `Blocked`). |
| **REVIEW** | Strong Superclass (Key: `review_id`) | Core | Evaluative feedback submitted following a completed, verified rental stay. |
| **PROPERTY_REVIEW** | Subclass of REVIEW (Key: `review_id`) | Core | Tenant feedback regarding physical condition, noise, accuracy, and amenities of property. |
| **PERSON_REVIEW** | Subclass of REVIEW (Key: `review_id`) | Core | Interpersonal feedback evaluating a co-tenant (housemate) sharing an overlapping stay. |
| **CONVERSATION** | Strong (Key: `conversation_id`) | Core | Mediated communication channel linking customer/landlord with assigned staff. |
| **MESSAGE** | Weak of CONVERSATION (Partial: `message_no`) | Core | Text message or attachment exchanged within a staff-mediated conversation. |
| **NOTIFICATION** | Strong (Key: `notification_id`) | Core | Automated system alert informing users of requests, appointments, or reviews. |
| **STAFF_ASSIGNMENT** | Strong (Key: `assignment_id`) | Core | Operational work unit delegated by Moderator to Staff concerning a work item. |
| **HOUSING_WANTED_POST** | Strong (Key: `post_id`) | Stage 2 | Seeker's accommodation-wanted listing detailing location, dates, budget, and preferences. |
| **ACCOMMODATION_PROPOSAL** | Strong (Key: `proposal_id`) | Stage 2 | Landlord offer responding to a housing-wanted post, proposing an apartment or room. |
| **EXTENSION_REQUEST** | Strong (Key: `extension_id`) | Stage 2 | Tenant formal petition to prolong an ongoing rental stay beyond contract end date. |
| **MAINTENANCE_REQUEST** | Strong (Key: `request_id`) | Stage 2 | Tenant formal report of equipment failure or repair issue during an active stay. |

---

## 20. Relationships Register (R01 – R37)

| ID | Action / Verb | Entities | Ratio | Participation (min,max) | Operational Meaning |
| :---: | :--- | :--- | :---: | :--- | :--- |
| **R01** | attends | STUDENT, UNIVERSITY | N:1 | STUDENT (1,1); UNIVERSITY (0,N) | Associates a verified student with their primary educational institution. |
| **R02** | has campus* | UNIVERSITY, CAMPUS | 1:N | UNIVERSITY (1,N); CAMPUS (1,1) | Identifies distinct physical campuses belonging to a university. |
| **R03** | owns | LANDLORD, APARTMENT | 1:N | LANDLORD (0,N); APARTMENT (1,1) | Tracks legal ownership of an apartment by exactly one registered landlord. |
| **R04** | has room* | APARTMENT, ROOM | 1:N | APARTMENT (1,N); ROOM (1,1) | Identifies private bedrooms composing an apartment (identifying relationship). |
| **R05** | provides | APARTMENT, FACILITY | M:N | APARTMENT (0,N); FACILITY (0,N) | Specifies amenities and appliances available within an apartment. |
| **R06** | near | APARTMENT, CAMPUS | M:N | APARTMENT (0,N); CAMPUS (0,N) | Quantifies proximity (`distance_km`, `travel_time_minutes`) between apartment and campus. |
| **R07** | is verified by | APARTMENT, APARTMENT_VERIFICATION | 1:N | APARTMENT (0,N); VERIFICATION (1,1) | Logs physical inspections performed on an apartment over time. |
| **R08** | scheduled on | APARTMENT, CALENDAR_ENTRY | 1:N | APARTMENT (0,N); ENTRY (1,1) | Connects time allocations to an apartment's availability calendar. |
| **R09** | scheduled on / covers | CALENDAR_ENTRY, ROOM | N:1 | ENTRY (0,1); ROOM (0,N) | Restricts calendar allocation to a specific private bedroom when not for whole unit. |
| **R10** | reserves | RENTAL_CONTRACT, CALENDAR_ENTRY | 1:N | CONTRACT (0,N); ENTRY (0,1) | Links a confirmed contract to its reserved calendar periods. |
| **R11** | publishes | USER (Customer), HOUSING_WANTED_POST | 1:N | USER (0,N); POST (1,1) | Links a seeker to their active housing requirement posts. |
| **R12** | submits | LANDLORD, ACCOMMODATION_PROPOSAL | 1:N | LANDLORD (0,N); PROPOSAL (1,1) | Tracks landlord offers responding to housing-wanted posts. |
| **R13** | answers | HOUSING_WANTED_POST, ACCOMMODATION_PROPOSAL | 1:N | POST (0,N); PROPOSAL (1,1) | Associates proposals directly with the housing-wanted post they target. |
| **R14** | offers a listing | ACCOMMODATION_PROPOSAL, LISTING / APARTMENT | 1:1 | PROPOSAL (1,1); LISTING (0,N) | Identifies the specific property offered in a landlord's proposal. |
| **R15** | requests viewing | USER (Customer), VIEWING_REQUEST | 1:N | USER (0,N); VIEWING (1,1) | Tracks which customer filed a property viewing request. |
| **R16** | is accompanied with | VIEWING_REQUEST, RENTAL_APPLICATION | N:1 | VIEWING (1,1); APPLICATION (0,N) | Identifies target property/application for an on-site viewing. |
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

## 21. Open Decisions Resolution Register

Every previously recorded open decision (D01–D16) is formally closed as follows:

| Decision ID | Topic | Final Resolution Status | Formal Rule / Assumption |
| :---: | :--- | :--- | :--- |
| **D01** | Combining roles | **Resolved:** Disjoint partial specialization. A user is at most one subclass (`STUDENT`, `LANDLORD`, `STAFF`, `MODERATOR`, `ADMIN`). Ordinary customer is base `USER`. | Assumption A1 |
| **D02** | Switching whole vs. shared modes | **Resolved:** Handled dynamically via `CALENDAR_ENTRY`. Exclusive whole-unit booking blocks all rooms; a room booking blocks whole-unit bookings. | Rule B01 |
| **D03** | Shared-room bed allocation | **Resolved:** Shared rooms are completely removed. Only Private Rooms (capacity = 1) and Entire Apartments are supported. | Rule B01, Pillars |
| **D04** | Group applications | **Resolved:** Exactly one primary applicant/tenant per application and contract. Group rentals require separate individual agreements. | Assumption A3 |
| **D05** | Approval authority & Ownership | **Resolved:** Field staff inspect; only Moderators (or Admins) approve publication. Each apartment is owned by exactly one landlord. | Rule B06, Assumption A2 |
| **D06** | Capacity reservation & Holds | **Resolved:** Only confirmed contracts create `Reserved` calendar entries. Temporary holds, viewings, and applications never reserve capacity. | Rule B01, Assumption A7 |
| **D07** | Move-in/move-out & Stay history | **Resolved:** Contract maintains separate planned dates and actual dates (`actual_move_in`, `actual_move_out`). Review eligibility requires `actual_move_in`. | Rule B04 |
| **D08** | Housemate review timing | **Resolved:** Requires both participants to have overlapping actual stay intervals in the same apartment. | Rule B04 |
| **D09** | Review limits & Multiplicity | **Resolved:** Exactly one property review and one housemate review per co-tenant per eligible stay. Self-reviews strictly forbidden. | Assumption A8, Rule B04 |
| **D10** | Housemate communication & Privacy | **Resolved:** No unmediated off-platform contact exposed. Discovery displays compatible lifestyle preferences; direct contact passes through staff. | Rule B03 |
| **D11** | Staff workload & Supervision | **Resolved:** Decoupled into frontline field operations (`STAFF`) and supervisory dispatch/governance (`MODERATOR`) via `STAFF_ASSIGNMENT`. | Assumption A10, R34, R35 |
| **D12** | Verification scope & Expiry | **Resolved:** Physical check recorded in `APARTMENT_VERIFICATION` covering condition, photos, facilities, and rules with `next_check_due`. | Section 6, R07 |
| **D13** | Campus proximity measurement | **Resolved:** Modeled via `near` relationship between `APARTMENT` and `CAMPUS` recording `distance_km` and `travel_time_minutes`. | Relationship R06, Section 7 |
| **D14** | Maintenance workflow & Dispatch | **Resolved:** Tenant raises `MAINTENANCE_REQUEST` under active contract; staff inspects and tracks; moderator authorizes. | Relationship R28, Rule B06 |
| **D15** | Revenue & Optional Entities | **Resolved:** Pruned from agreed ER scope. Honor, Commission, and Advertisement entities are excluded from core database deliverables. | Section 19 |
| **D16** | Badges & Honors Criteria | **Resolved:** Deferred to future expansion; excluded from the approved ER schema. | Section 19 |
