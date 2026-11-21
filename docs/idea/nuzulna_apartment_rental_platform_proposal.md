# Project Proposal: Nuzulna Apartment Rental Platform

**Institution:** Cairo University - Faculty of Engineering  
**Department:** Computer Engineering Department  
**Course:** Introduction to Database Systems (SEM)  
**Team Number:** 9  
**Date:** November 2026 (Phase 1 ERD Report Alignment)  

---

## Team Information

### Team Members
| Name | SEC | B.N | Email |
| :--- | :---: | :---: | :--- |
| اسماعيل اسامه محمد | 2 | 91250606 | mohamed.tealeb05@eng-st.cu.edu.eg |
| علي فتحي محمود | 2 | 91250704 | mahmoud.mohamed062@eng-st.cu.edu.eg |
| سعيد مدحت محمد | 2 | 91250672 | mohamed.mohamed066@eng-st.cu.edu.eg |
| احمد محمد محمود | 2 | 91250706 | mahmoud.mohamed08@eng-st.cu.edu.eg |

---

## 1. Problem Definition & Proposed Solution

### 1.1 Real-World Problem Context
Finding suitable accommodation in Egypt—especially for university students living away from home and young professionals—presents persistent structural challenges in the local market:
1. **Listing Inaccuracies:** Photos and descriptions frequently exaggerate apartment conditions, furnishing, and amenities.
2. **Rental Ambiguity:** Tenants often discover unclear boundaries between renting a whole apartment versus a private bedroom in a shared flat.
3. **Incompatible Housemates:** Shared housing frequently fails due to unaligned living habits (smoking, quiet hours, cleanliness, guest policies) and lack of transparent discovery.
4. **Unmediated Landlord Conflicts:** Direct interactions often lead to unrecorded commitments, erratic price shifts, and unaddressed maintenance issues.
5. **Lack of Stay-Verified Reviews:** Existing platforms mix generic comments with unverified reviews, making it impossible to distinguish genuine living feedback from fake promotional claims.

### 1.2 Nuzulna Solution
Nuzulna is a managed, staff-mediated apartment rental ecosystem tailored for Egypt. It connects accommodation seekers with verified landlords through an operationally accountable platform. Rather than acting as an unmonitored bulletin board, Nuzulna establishes an end-to-end managed workflow where staff physically verify properties, accompany viewings, mediate communications, draft standard offers, and dispatch maintenance, supervised by operational moderators.

### Key Product Pillars (Latest Confirmed Direction)
* **Two Supported Rental Formats (Entire Apartment & Private Room):** The system strictly supports two rental models:
  1. *Entire Apartment:* Exclusive lease of the whole unit.
  2. *Private Room in a Shared Apartment:* Exclusive private bedroom with shared access to common areas (kitchen, bathroom, living area).  
  *(Shared-room rentals and multi-occupancy per bedroom have been completely removed from scope).*
* **Strict Staff Mediation:** Customers and landlords never communicate directly. All conversations, offers, viewing arrangements, and extension requests pass exclusively through assigned platform staff.
* **Property Verification Workflow & Moderator Approval:** Every listing undergoes a structured physical check by field staff before a Moderator grants final publication approval (`Draft` → `Submitted` → `Under Verification` → `Changes Required` → `Published`).
* **Stay-Verified Dual Reviews:** Separate reviews for Accommodation (property condition, facilities) and Housemates (co-tenants sharing the apartment). Housemate reviews strictly require recorded overlapping stays in the same apartment.
* **University-Focused Discovery:** Students can discover housing near their campus and find housemates attending the same university or faculty.
* **Bidirectional Housing Discovery:** Customers browse available properties, but can also publish Housing-Wanted Posts that landlords answer with tailored proposals relayed through staff.
* **Conflict-Free Availability Calendar:** Dynamic calendar entries (`Reserved` and `Blocked`) prevent overlapping whole-apartment and private-room bookings. An entire-apartment lease blocks all rooms; a private-room lease blocks whole-apartment leases for overlapping dates.

---

## 2. System Users and Privileges

The system models platform participants through a clean specialization hierarchy where every person is a **USER**, inheriting core identity, profile, and security attributes, and optionally specializing into **STUDENT**, **LANDLORD**, **STAFF**, **MODERATOR**, or **ADMIN** (*disjoint partial specialization*). A user who specializes in none of these is an ordinary **Customer**.

### 2.1 User Hierarchy
| User Role | Hierarchy Type | System Purpose & Operational Scope |
| :--- | :--- | :--- |
| **USER (Customer)** | Strong Superclass | Registered platform participant holding identity, authentication credentials, and living habit preferences. An ordinary Customer searches accommodation, posts housing-wanted needs, requests viewings, submits rental applications, manages active stays, requests extensions, reports maintenance, and writes stay-verified reviews. |
| **STUDENT** | Subclass of USER | Inherits all customer capabilities; adds university affiliation, faculty, program, study year, and academic term dates; accesses campus-proximity discovery and verified student badges. |
| **LANDLORD** | Subclass of USER | Property owner who lists residential units for lease, coordinates verification with staff, responds to housing-wanted posts with proposals, negotiates rental terms via staff, and views property occupancy dashboards. |
| **STAFF** | Subclass of USER | Frontline operational field agents who conduct on-site physical property verifications, accompany customers on viewings, mediate landlord-customer messages, and inspect reported maintenance issues. |
| **MODERATOR** | Subclass of USER | Desk-based operational supervisors who assign tasks to field staff, review inspection checklists to approve listings for publication, verify student enrollment credentials, and audit/moderate stay reviews. |
| **ADMIN** | Subclass of USER | Technical platform administrators who manage user accounts and global permissions, configure system-wide parameters, audit platform logs, and manage platform analytics. |

### 2.2 Detailed Role & Privileges Matrix
| Functional Capability / Operation | Customer | Student | Landlord | Staff | Moderator | Admin |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Maintain Profile & Living Preferences** | Full | Full | Full | Full | Full | Full |
| **Search Accommodation & Match Housemates** | Full | Full (Campus) | View Only | Operational | Full | Full |
| **Publish Housing-Wanted Posts** | Full | Full | No | Mediate | Review | Manage |
| **Submit Apartment Listings** | No | No | Full | Assist | Review | Manage |
| **Conduct Physical Property Verification** | No | No | Cooperate | Perform | Review Report | Oversee |
| **Request Accommodation Viewings** | Full | Full | Coordinate | Accompany | Dispatch | Oversee |
| **Verify Student Enrollment Status** | No | Self-Submit | No | No | Full (Approve) | Full |
| **Submit Rental Application** | Full | Full | Review/Decide | Coordinate | Monitor | Override |
| **Confirm Contract & Reserve Capacity** | Acknowledge | Acknowledge | Accept/Decline | Draft/Manage | Supervise | Manage |
| **Request Rental Extension** | Full | Full | Approve/Reject | Coordinate | Supervise | Override |
| **Report Maintenance Issue** | Full | Full | View Owned | Forward/Track | Authorize | Manage |
| **Submit Stay-Verified Review (Property/Housemate)** | Eligible Stays | Eligible Stays | No | Report | Moderate/Hide | Manage |
| **Dispatch Staff Assignments** | No | No | No | Self/Accept | Full (Assign) | Full |
| **Platform Analytics & Configuration** | No | No | Apartment Dash | Staff Dash | Moderator Dash | Full Dash |

---

## 3. Core Operating Rules & Formal Assumptions

### 3.1 Business Restrictions
* **B01 — Availability & Mutual Exclusion:** Reserved calendar entries of one apartment must not conflict on overlapping dates. An exclusive whole-apartment booking prevents any room bookings for that duration. A booked private room prevents an exclusive whole-apartment booking for overlapping dates. A room cannot be double-booked (shared rooms removed). Viewings and proposals never reserve capacity.
* **B02 — Preservation of Agreed Terms:** Agreed rental terms (rent, deposit, utilities, extra charges) are snapshot directly onto `RENTAL_CONTRACT` upon creation. Subsequent modifications to the listing or room attributes never retroactively alter existing contracts.
* **B03 — Staff-Mediated Interaction:** No direct communication channel or contact data exchange exists between customers and landlords. All messages, negotiation offers, and viewing requests pass exclusively through assigned `STAFF`.
* **B04 — Stay-Verified Housemate Reviews:** A Property Review requires a reviewer contract for that property with a recorded `actual_move_in`. A Person Review evaluates a co-tenant (housemate) and requires both participants to have overlapping actual stay intervals in the same apartment. Self-reviews are strictly forbidden. Exactly one property review and one housemate review per co-tenant is permitted per eligible stay.
* **B05 — Format Consistency:** A room specification is mandatory when the rental format is `Private room`, and the room must belong to the referenced apartment. Landlords can only propose apartments they legally own.
* **B06 — Role Boundaries & Publication Authority:** Only Customers can publish housing posts, request viewings, and apply for leases. Only Landlords can submit listings and proposals. Field Staff perform physical inspections, but only Moderators (or Admins) can approve a listing from `Under verification` to `Published`.
* **B07 — Extension Verification:** An extension request does not alter calendar availability until formally approved. Approved extensions update calendar entries preserving continuous tenancy.
* **B08 — Contract-Calendar Binding:** Every `Confirmed` or `Active` contract must be associated with at least one `Reserved` calendar entry spanning its agreed occupancy dates.
* **B09 — Account Lifecycle & Data Integrity:** Physical hard deletes are enforced for user accounts; cascade deletion walks through owned profiles and student records. Published reviews set author/target to null (`User deleted`) to preserve historical integrity.

### 3.2 Formal Assumptions Register
* **A1 — Specialization Hierarchy:** `USER` specializes into `STUDENT`, `LANDLORD`, `STAFF`, `MODERATOR`, and `ADMIN` as 5 disjoint partial subclasses. An ordinary customer is simply a base `USER` without subclass extensions. (Resolves D01).
* **A2 — Single Ownership:** Each apartment is owned by exactly one landlord. Joint/corporate ownership is represented through a single landlord account. (Resolves D05).
* **A3 — Single Applicant per Agreement:** Each rental application and contract names exactly one primary tenant. Group rentals are handled by multiple individual agreements. (Resolves D04).
* **A4 — Non-Duplicative Contract Relationships:** `RENTAL_CONTRACT` reaches tenant, apartment, and room exclusively through its linked `RENTAL_APPLICATION` to prevent redundant cycles and ensure referential consistency.
* **A6 — Offer Lifecycle Modeling:** A formal rental offer is represented directly as a `RENTAL_CONTRACT` in `Draft` or `Awaiting confirmation` status, avoiding a redundant `OFFER` entity. (Resolves D05/D06).
* **A7 — Calendar Structure:** Only `Reserved` (contracts) and `Blocked` (owner/maintenance) create calendar entries. Pending applications and viewings do not lock capacity. (Resolves D06).
* **A8 — Review Cardinality Restriction:** Exactly one property review and one housemate review per co-tenant is permitted per eligible stay. (Resolves D08/D09).
* **A9 — Descriptive Notification Pointers:** `NOTIFICATION` references target entities via descriptive fields (`related_type`, `related_id`) rather than dozens of nullable foreign keys.
* **A10 — Moderator-Dispatched Staff Work Items:** `STAFF_ASSIGNMENT` is dispatched by a Moderator to a Staff member, concerning a polymorphic work item (`APARTMENT_VERIFICATION`, `VIEWING_REQUEST`, `PROPOSAL`, `RENTAL_APPLICATION`, `EXTENSION_REQUEST`, `MAINTENANCE_REQUEST`).

---

## 4. Entity-Relationship Model (Confirmed 28 Entities)

### 4.1 Core Tier Entities (Essential Rental Lifecycle)
1. **USER** *(Strong Superclass, Key: `user_id`)*: Registered person on the platform holding identity, credentials, contact channels, and living habit preferences.
2. **STUDENT** *(Subclass of USER, Key: `user_id`)*: University student capturing faculty, program, study year, student number, term dates, and verified status.
3. **LANDLORD** *(Subclass of USER, Key: `user_id`)*: Property owner who lists residential units and coordinates rentals.
4. **STAFF** *(Subclass of USER, Key: `user_id`)*: Frontline field agent handling verifications, accompanied viewings, and mediated messaging.
5. **MODERATOR** *(Subclass of USER, Key: `user_id`)*: Operational supervisor dispatching tasks to staff, approving listing publications, verifying students, and auditing reviews.
6. **ADMIN** *(Subclass of USER, Key: `user_id`)*: Platform administrator with governance over user accounts and global settings.
7. **UNIVERSITY** *(Strong, Key: `university_id`)*: Accredited higher education institution referenced in student profiles and housing discovery.
8. **CAMPUS** *(Weak of UNIVERSITY, Partial Key: `campus_name`)*: Physical campus branch of a university, storing coordinates for geographic proximity.
9. **APARTMENT** *(Strong, Key: `apartment_id`)*: Landlord-owned residential unit offered as an entire apartment or subdivided into private bedrooms.
10. **ROOM** *(Weak of APARTMENT, Partial Key: `room_number`)*: Private bedroom within a shared apartment, leased exclusively to one tenant (capacity 1).
11. **AMENITY / FACILITY** *(Strong, Key: `amenity_id`)*: Standardized amenity or appliance (WiFi, elevator, AC) provided by apartments.
12. **APARTMENT_VERIFICATION** *(Strong, Key: `verification_id`)*: On-site physical inspection performed by field staff to validate listing accuracy before publication.
13. **VIEWING_REQUEST** *(Strong, Key: `viewing_id`)*: Customer request to visit an apartment accompanied by assigned staff.
14. **VIEWING_APPOINTMENT** *(Weak of VIEWING_REQUEST, Partial Key: `appointment_no`)*: Scheduled visit slot agreed upon by customer, landlord, and accompanying staff.
15. **RENTAL_APPLICATION** *(Strong, Key: `application_id`)*: Customer's formal submission to lease an entire apartment or private room for a defined period.
16. **RENTAL_CONTRACT** *(Strong, Key: `contract_id`)*: Binding rental agreement between landlord and tenant capturing agreed terms, planned dates, and actual stay occupancy.
17. **CALENDAR_ENTRY** *(Weak of APARTMENT, Partial Key: `entry_no`)*: Time allocation on an apartment or room calendar (`Reserved` or `Blocked`).
18. **REVIEW** *(Strong Superclass, Key: `review_id`)*: Evaluative feedback submitted following a completed, verified rental stay.
19. **PROPERTY_REVIEW** *(Subclass of REVIEW, Key: `review_id`)*: Evaluates physical condition, noise, accuracy, and amenities of a rented apartment/room.
20. **PERSON_REVIEW** *(Subclass of REVIEW, Key: `review_id`)*: Evaluates a co-tenant (housemate) sharing an actual overlapping stay in the same apartment.
21. **CONVERSATION** *(Strong, Key: `conversation_id`)*: Mediated communication thread linking a customer or landlord with assigned staff.
22. **MESSAGE** *(Weak of CONVERSATION, Partial Key: `message_no`)*: Individual message exchanged within a staff-mediated conversation.
23. **NOTIFICATION** *(Strong, Key: `notification_id`)*: Automated system alert informing a user of request updates, appointments, or review eligibility.
24. **STAFF_ASSIGNMENT** *(Strong, Key: `assignment_id`)*: Operational task delegated by a Moderator to a Staff member.

### 4.2 Stage 2 Tier Entities (Operational Depth & Lifecycle Management)
25. **HOUSING_WANTED_POST** *(Strong, Key: `post_id`)*: Seeker's published housing request detailing location, dates, budget, and housemate preferences.
26. **ACCOMMODATION_PROPOSAL** *(Strong, Key: `proposal_id`)*: Landlord offer responding to a housing-wanted post, proposing a matching apartment or room.
27. **EXTENSION_REQUEST** *(Strong, Key: `extension_id`)*: Tenant's petition to prolong an ongoing rental stay beyond the original contract end date.
28. **MAINTENANCE_REQUEST** *(Strong, Key: `request_id`)*: Tenant's formal report of an equipment failure or repair issue within an apartment or room during an active stay.

*(Note: Pruned optional entities such as HONOR, COMMISSION, ADVERTISEMENT, EXTERNAL_PROVIDER, and FORWARDING_ATTEMPT have been formally excluded from the core agreed ER schema).*

---

## 5. Relationships Register (R01 – R37)

| ID | Action / Verb | Entities | Ratio | Participation (min,max) | Operational Real-World Meaning |
| :---: | :--- | :--- | :---: | :--- | :--- |
| **R01** | attends | STUDENT, UNIVERSITY | N:1 | STUDENT (1,1); UNIVERSITY (0,N) | Associates a verified student with their educational institution. |
| **R02** | has campus* | UNIVERSITY, CAMPUS | 1:N | UNIVERSITY (1,N); CAMPUS (1,1) | Identifies distinct physical campuses belonging to a university. |
| **R03** | owns | LANDLORD, APARTMENT | 1:N | LANDLORD (0,N); APARTMENT (1,1) | Tracks legal ownership of an apartment by exactly one registered landlord. |
| **R04** | has room* | APARTMENT, ROOM | 1:N | APARTMENT (1,N); ROOM (1,1) | Identifies private bedrooms composing an apartment. |
| **R05** | provides | APARTMENT, FACILITY | M:N | APARTMENT (0,N); FACILITY (0,N) | Specifies amenities and appliances available within an apartment. |
| **R06** | near | APARTMENT, CAMPUS | M:N | APARTMENT (0,N); CAMPUS (0,N) | Quantifies proximity (distance_km, travel_time_minutes) between apartment and campus. |
| **R07** | is verified by | APARTMENT, APARTMENT_VERIFICATION | 1:N | APARTMENT (0,N); VERIFICATION (1,1) | Logs physical inspections performed on an apartment over time. |
| **R08** | scheduled on | APARTMENT, CALENDAR_ENTRY | 1:N | APARTMENT (0,N); ENTRY (1,1) | Connects time allocations to an apartment's availability calendar. |
| **R09** | scheduled on / covers | CALENDAR_ENTRY, ROOM | N:1 | ENTRY (0,1); ROOM (0,N) | Restricts a calendar allocation to a specific private bedroom when not for the whole unit. |
| **R10** | reserves | RENTAL_CONTRACT, CALENDAR_ENTRY | 1:N | CONTRACT (0,N); ENTRY (0,1) | Links a confirmed contract to its reserved calendar periods. |
| **R11** | publishes | USER (Customer), HOUSING_WANTED_POST | 1:N | USER (0,N); POST (1,1) | Links a seeker to their active housing requirement posts. |
| **R12** | submits | LANDLORD, ACCOMMODATION_PROPOSAL | 1:N | LANDLORD (0,N); PROPOSAL (1,1) | Tracks landlord offers responding to housing-wanted posts. |
| **R13** | answers | HOUSING_WANTED_POST, ACCOMMODATION_PROPOSAL | 1:N | POST (0,N); PROPOSAL (1,1) | Associates proposals directly with the housing-wanted post they target. |
| **R14** | offers a listing | ACCOMMODATION_PROPOSAL, LISTING / APARTMENT | 1:1 | PROPOSAL (1,1); LISTING (0,N) | Identifies the specific property offered in a landlord's proposal. |
| **R15** | requests viewing | USER (Customer), VIEWING_REQUEST | 1:N | USER (0,N); VIEWING (1,1) | Tracks which customer filed a property viewing request. |
| **R16** | is accompanied with | VIEWING_REQUEST, RENTAL_APPLICATION | N:1 | VIEWING (1,1); APPLICATION (0,N) | Identifies the target apartment/application for an on-site viewing. |
| **R17** | scheduled as* | VIEWING_REQUEST, VIEWING_APPOINTMENT | 1:N | VIEWING (0,N); APPOINTMENT (1,1) | Links viewing requests to their scheduled appointment slots. |
| **R18** | submits | USER (Customer), RENTAL_APPLICATION | 1:N | USER (0,N); APPLICATION (1,1) | Connects an applicant to their submitted rental applications. |
| **R19** | applies for apartment | RENTAL_APPLICATION, APARTMENT | N:1 | APPLICATION (1,1); APARTMENT (0,N) | Identifies the property targeted in a rental application. |
| **R20** | applies for room | RENTAL_APPLICATION, ROOM | N:1 | APPLICATION (0,1); ROOM (0,N) | Identifies the specific private room requested in a rental application. |
| **R21** | results in | RENTAL_APPLICATION, RENTAL_CONTRACT | 1:1 | APPLICATION (0,1); CONTRACT (1,1) | Connects an approved application to its resulting rental contract. |
| **R22** | extended by | RENTAL_CONTRACT, EXTENSION_REQUEST | 1:N | CONTRACT (0,N); EXTENSION (1,1) | Logs extension requests submitted against an ongoing rental contract. |
| **R23** | writes | USER, REVIEW | 1:N | USER (0,N); REVIEW (1,1) | Identifies the tenant authoring a verified stay review. |
| **R24** | based on | REVIEW, RENTAL_CONTRACT | N:1 | REVIEW (1,1); CONTRACT (0,N) | Binds a review to the reviewer's contract establishing stay eligibility. |
| **R25** | is about property | PROPERTY_REVIEW, APARTMENT | N:1 | REVIEW (1,1); APARTMENT (0,N) | Identifies the apartment being evaluated in a property review. |
| **R26** | is about person | PERSON_REVIEW, USER | N:1 | REVIEW (1,1); USER (0,N) | Identifies the specific housemate being evaluated. |
| **R27** | is about stay | PERSON_REVIEW, RENTAL_CONTRACT | N:1 | REVIEW (1,1); CONTRACT (0,N) | Identifies the target housemate's contract confirming overlapping stay. |
| **R28** | raises | RENTAL_CONTRACT, MAINTENANCE_REQUEST | 1:N | CONTRACT (0,N); REQUEST (1,1) | Tracks maintenance issues filed under an active rental contract. |
| **R29** | takes part in | USER, CONVERSATION | 1:N | USER (0,N); CONVERSATION (1,1) | Connects a customer or landlord to a staff-mediated dialogue thread. |
| **R30** | handled by | STAFF, CONVERSATION | 1:N | STAFF (0,N); CONVERSATION (1,1) | Assigns a staff member to moderate and handle a conversation thread. |
| **R31** | contains* | CONVERSATION, MESSAGE | 1:N | CONVERSATION (1,N); MESSAGE (1,1) | Composes messages within a conversation; weak identifying link. |
| **R32** | sends | USER, MESSAGE | 1:N | USER (0,N); MESSAGE (1,1) | Identifies the exact user authoring an individual message. |
| **R33** | receives | USER, NOTIFICATION | 1:N | USER (0,N); NOTIFICATION (1,1) | Delivers automated system alerts to the designated user. |
| **R34** | performs | STAFF, STAFF_ASSIGNMENT | 1:N | STAFF (0,N); ASSIGNMENT (1,1) | Assigns an operational task to a responsible field staff member. |
| **R35** | assigns | MODERATOR, STAFF_ASSIGNMENT | 1:N | MODERATOR (0,N); ASSIGNMENT (0,1) | Tracks supervisory dispatch of staff assignments by a Moderator. |
| **R36** | concerns | STAFF_ASSIGNMENT, WORK_ITEM (Polymorphic) | N:1 | ASSIGNMENT (1,1); ITEM (0,N) | Binds an assignment to its target work task (verification, viewing, etc.). |
| **R37** | verifies student | MODERATOR, STUDENT | 1:N | MODERATOR (0,N); STUDENT (0,1) | Tracks which moderator reviewed and approved student enrollment status. |
