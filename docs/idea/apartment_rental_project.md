# Apartment Rental Platform — Project Concept and Scope

**Version:** 0.1 — Working draft  
**Updated:** 14 October 2026  
**Initial market:** Egypt  
**Project name:** To be decided

## 1. Purpose of this document

This document defines the product idea, its users, major features, operating model, and important business rules. It is intended to support project submission, team discussion, and later requirements analysis.

The focus is the application as a whole. Database tables, relationships, attributes, APIs, and technology choices will be designed separately.

Three labels distinguish the status of the ideas:

- **Confirmed direction:** Part of the current project vision.
- **Proposed detail:** A suggested way to make a confirmed feature work; open to revision.
- **Open decision:** A rule that the team still needs to settle.

This version adopts the latest scope: **whole-apartment rentals, private rooms, and shared rooms are supported in the product vision.** It replaces the earlier restriction to private bedrooms only. Inclusion in the vision does not mean every feature must be implemented in the first release.

## 2. Project overview

The project is an apartment rental platform that connects accommodation seekers with landlords through a managed, staff-mediated process. Users can search for an entire apartment, a private room in a shared apartment, or a place in a shared room. They can also publish housing requirements and receive suitable proposals through the platform.

The platform serves both students and non-students. Its strongest focus is university students studying away from home in Egypt, who need accommodation near their campus and may prefer to live with people from the same university or with compatible lifestyles.

Staff provide an operational link between landlords and customers. They verify that apartments match their descriptions, coordinate physical viewings, and participate in rental-related requests. Customers do not contact landlords directly through the intended service flow.

The central feature is **separate reviews of accommodation and the people a tenant actually lived with**. Review eligibility follows a completed contract or recorded living period. The aim is to help future tenants assess both the property and the shared living experience.

The business intends to earn revenue from advertisements and commissions on rentals.

## 3. Problem and product value

The application is designed around questions that a listing alone may not answer:

- Does the accommodation match its description?
- Is it available for the entire period I need?
- What exactly am I renting: an apartment, a private bedroom, or a place in a shared bedroom?
- Who will I live with, and do our expectations align?
- What do previous occupants say about the apartment and their housemates?
- Is the location suitable for my university or workplace?
- Who coordinates viewings, rental arrangements, extensions, and problems during my stay?

| Product element | Intended value |
| --- | --- |
| Staff verification and mediation | A coordinated rental process with recorded checks and a responsible point of contact |
| Reviews based on recorded stays | Feedback from people eligible through an actual rental experience |
| Separate property and people reviews | Distinguishes accommodation conditions from housemate behavior |
| University-oriented discovery | Helps students search around campuses and find relevant housemates |
| Multiple rental formats | Supports different budgets, privacy preferences, and household arrangements |
| Housing-wanted posts | Allows accommodation seekers to advertise their needs as well as browse supply |
| Calendar-based availability | Connects rental decisions to the dates and capacity actually available |

These are the intended product strengths, not a claim that no competing platform offers similar features.

## 4. Users and responsibilities

**Confirmed direction:** A standard User can be extended to Student, Landlord, Staff, or Admin. This is the current conceptual modeling direction; its database implementation will be discussed later.

| User category | Purpose and main capabilities |
| --- | --- |
| Standard user | Maintains a profile, searches for housing or housemates, posts housing needs, requests viewings, applies to rent, and manages their stay |
| Student | Has the standard user capabilities plus university and study information and university-oriented discovery options |
| Landlord | Owns the apartments posted on the platform, supplies listing information, responds to opportunities through the platform, and participates in rental decisions |
| Staff | Mediates between landlords and customers, checks apartments against their descriptions, accompanies or coordinates viewings, and handles assigned operational requests |
| Admin | Has additional platform permissions for managing users, listings, staff operations, and platform configuration |

**Terminology:** A customer is a person seeking or using the rental service. A tenant is someone renting accommodation. A housemate or flatmate shares an apartment; a roommate shares a bedroom. “Tenant” describes a user's participation in a rental and does not yet imply a separate account type.

**Open decisions:** Whether one person may hold multiple categories; how staff permissions differ from admin permissions; and who gives final approval for each rental or extension.

## 5. Accommodation and rental formats

### 5.1 Supported formats

| Format | What the customer rents | What may be shared |
| --- | --- | --- |
| Entire apartment | Exclusive use of the apartment for the agreed rental arrangement | Sharing among members of the renting group, if allowed |
| Private room | Exclusive use of a bedroom within a shared apartment | Kitchen, bathrooms, living areas, and other common spaces |
| Shared room | A place within a bedroom occupied by more than one person | The bedroom and the apartment's common spaces |

“Full room” means a privately rented bedroom. “Shared room” means that bedroom occupancy is shared. A whole-apartment listing may still describe its rooms even when they are not separately offered for rent.

### 5.2 Listing information

**Proposed detail:** Listings should describe:

- Location, area, nearby universities or campuses, and relevant transport access.
- Rental format, room arrangement, occupancy limits, and shared facilities.
- Rent, deposit, included utilities, extra charges, and minimum or maximum stay.
- Furniture, appliances, amenities, photos, and availability.
- Household expectations such as smoking, visitors, pets, noise, and cleaning.
- Verification status, the date of the last check, and what was checked.
- Eligible reviews and appropriate information about existing residents.

Property rules and individual preferences should be distinguishable. An apartment's no-smoking rule is different from one resident's personal preference.

### 5.3 Availability across rental formats

**Required consistency:** The same space cannot be allocated incompatibly for overlapping dates.

- An exclusive whole-apartment booking prevents separate bookings of its rooms or shared-room places for that period.
- An existing room booking prevents an incompatible whole-apartment booking.
- Shared-room rentals must remain within the room's available capacity.
- Listing changes must not silently alter an existing rental agreement.

**Open decisions:** Whether an apartment may switch between whole and shared rental modes; whether both options may be advertised simultaneously; and whether shared-room bookings reserve a named bed or simply one available place.

## 6. Listing publication and staff verification

**Confirmed direction:** Landlords add apartments, and staff verify that the apartment is as described.

**Proposed workflow:**

1. The landlord submits apartment details, rental options, prices, and photos.
2. The platform assigns staff to review the submission and arrange a visit.
3. Staff compare the actual accommodation with the listing and record findings.
4. The landlord corrects missing or inaccurate information where needed.
5. The listing is approved for publication according to the platform's rules.
6. Significant later changes may trigger another verification.

Suggested listing states are **Draft, Submitted, Under verification, Changes required, Published, Paused, and Archived**. These describe listing publication, not rental occupancy.

A verification label should state its scope and date. Checking an apartment's condition does not automatically establish ownership, guarantee future condition, or verify every statement made by a landlord.

**Open decisions:** Whether publication always requires a completed physical check; what evidence is collected; who approves publication; and when re-verification is necessary.

## 7. Search, discovery, and student features

### 7.1 Accommodation search

**Confirmed direction:** Users can search for apartments and rooms using specifications suited to their needs.

**Proposed filters:**

- Entire apartment, private room, or shared room.
- Location, requested dates, rental duration, and budget.
- Furnishing, amenities, room capacity, and household rules.
- Proximity to a university, a specific campus, or a workplace.
- Relevant resident preferences, university affiliation, and accommodation reviews.

Results should distinguish known rent from estimated additional costs. An apartment may be close to a university without having residents who attend it; these are separate search criteria.

### 7.2 University-focused experience

**Confirmed direction:** Students receive additional functionality without excluding other users.

- Add university and study information to their profiles.
- Search near the university or campus they attend.
- Find housemates from the same university.
- Search for accommodation covering their intended study period.

**Proposed refinements:** Faculty, study year, academic-term dates, and optional student-status verification. University affiliation and verified student status should be displayed separately if verification is introduced.

**Open decision:** Whether proximity initially means a chosen neighborhood, measured geographic distance, or estimated travel time. Travel time requires an additional routing or transport-data service.

## 8. Housemate discovery and matching

**Confirmed direction:** Users may search for people as well as accommodation. Preferences can include attending the same university, sharing a workplace or work context, and compatible living habits.

Matching should help users understand potential fit before committing to a shared home.

**Proposed preference areas:** Smoking, quiet hours, usual schedule, cleaning expectations, visitors, pets, budget, location, and intended stay dates.

Two situations should be supported in the product design:

1. **Joining an existing household:** Understand who is expected to share the apartment during the proposed stay.
2. **Finding a person first:** Identify another accommodation seeker, then look for suitable housing together.

Shared bedrooms add another distinction: someone sharing a bedroom may need closer alignment than someone sharing only the apartment.

**Proposed approach:** Start with explicit filters and visible agreements or differences. Missing information remains unknown. Future AI may interpret free-text preferences and explain matches, but should not present compatibility as a guaranteed outcome.

**Open decisions:** Whether matches can message one another directly, which profile fields are visible, and whether applying together is part of the first release. The restriction on customer–landlord contact does not itself settle customer–customer communication.

## 9. Housing-wanted posts and landlord proposals

**Confirmed direction:** Discovery works in both directions. Users browse available accommodation, and users can publish what they need so landlords can propose suitable options.

A housing-wanted post may describe the desired location, rental format, budget, dates, university or workplace proximity, and housemate preferences.

Example:

> A student needs a private room near their campus for one semester and would prefer an apartment with other students from the same university.

**Proposed workflow:**

1. The customer publishes their requirements.
2. A landlord identifies a relevant post and submits an accommodation proposal.
3. The platform or assigned staff checks and relays the proposal to the customer.
4. The customer expresses interest or declines.
5. An interested customer proceeds through the normal viewing and application process.

Suggested post states are **Open, Paused, Fulfilled, Expired, and Withdrawn**.

Landlords responding to these posts do not receive an unrestricted direct contact channel. A proposal is an invitation to consider accommodation; it does not reserve it or create a contract.

## 10. Communication and notifications

### 10.1 Staff-mediated communication

**Confirmed direction:** Chatting is part of the application, but customers do not directly contact landlords. Staff mediate communication to support the service and keep rental activity within the business.

**Proposed communication structure:**

- Customers communicate with their assigned staff through the platform.
- Landlords communicate with staff about listings, proposals, and rental requests.
- Staff relay relevant questions, responses, offers, and decisions.
- Operational conversations are associated with the relevant listing or request.

The interface should not expose landlord contact details to customers through profiles or listing text. The scope of staff accompaniment and how real-life contact is managed remain operational decisions; the app alone cannot prevent all off-platform communication.

### 10.2 Notifications

Notify the relevant people about request updates, viewing schedules, staff assignments, proposals, contract confirmation, move-in and end dates, extensions, maintenance progress, and review eligibility.

**Proposed starting point:** In-app notifications. Email, SMS, and push notifications are possible integrations, not confirmed requirements.

## 11. Viewing requests

**Confirmed direction:** Users request apartment viewings, requests have states, and staff must participate in the visit process.

**Proposed workflow:** The customer requests a suitable time; staff coordinate availability with the landlord, confirm the appointment, accompany the viewing, and record its outcome.

Suggested states are **Requested, Being arranged, Scheduled, Completed, Cancelled, and No-show**. Rescheduling changes the appointment while retaining its history; an unavailable request may be declined.

A scheduled viewing must fit the staff member's availability and the property's access arrangements. **A viewing does not reserve accommodation.**

## 12. Rental applications, offers, and contracts

### 12.1 Rental applications

**Confirmed direction:** Applications record a customer's request to rent for a particular period. They have a lifecycle and are connected to availability.

An application identifies the requested accommodation, dates, and relevant requirements. Staff coordinate the landlord's response and any changes to the proposed terms.

Suggested states are **Submitted, Under review, Awaiting information, Offer issued, Accepted, Rejected, Withdrawn, and Expired**. Exact transitions and approval responsibilities remain open.

### 12.2 Rental offers

**Proposed detail:** A formal offer makes the agreed accommodation, dates, rent, deposit, utilities, charges, and response deadline visible outside chat. The customer can accept or decline it.

Receiving an offer is different from having a confirmed contract. If temporary holds are introduced, their duration and effect on availability must be explicit.

### 12.3 Rental contracts and actual stays

**Confirmed direction:** Contracts record rental arrangements, have states, and determine occupancy and later review eligibility.

Suggested contract states are **Draft, Awaiting confirmation, Confirmed, Active, Completed, Cancelled, and Ended early**.

- Confirmation commits accommodation for the agreed period.
- Activation records the beginning of the stay according to the chosen move-in rule.
- Completion records an ended stay under the platform's completion policy.
- Cancellation before occupancy is different from a tenant moving out early.

Agreed terms should remain available even if the landlord later changes the advertised price or description. Planned contract dates and actual occupancy dates may differ and should remain distinguishable.

**Open decisions:** Required confirmations or signatures; whether payment is needed before confirmation; who records move-in and move-out; and how early departures affect the agreement and review eligibility. Digital signing and online payment processing are not yet committed features.

## 13. Apartment calendars and availability

**Confirmed direction:** Every apartment has a calendar linked to rental activity.

The apartment calendar should provide an overview of the whole property and, when relevant, the availability of each room or shared-room place. A single occupied/free label is insufficient for an apartment that is only partly occupied.

| Calendar information | Proposed effect |
| --- | --- |
| Confirmed rental dates | Reserve the agreed accommodation and capacity |
| Active stay | Shows current occupancy |
| Approved extension | Extends the existing reservation after checking conflicts |
| Pending application | Appears as pending activity; does not automatically consume capacity |
| Temporary hold, if introduced | Reserves capacity until an explicit expiry time |
| Viewing appointment | Schedules access without reserving rental capacity |
| Maintenance or owner unavailability | Blocks affected accommodation only when it cannot be rented |

Availability must remain consistent when two customers request the same accommodation or when an extension overlaps a future booking. Calendar updates should follow confirmed business actions rather than merely visual changes.

**Open decisions:** Date boundaries, move-in/out times, turnaround gaps, hold policy, and which calendar details each user category may see.

## 14. Rental extensions

**Confirmed direction:** Tenants can request extensions. Requests have states, require staff involvement, and affect the calendar when approved.

**Proposed workflow:**

1. The tenant requests a new end date before the current rental ends.
2. Staff check availability and coordinate proposed terms with the landlord.
3. The customer reviews any changed terms.
4. Required parties approve the extension.
5. The agreement and calendar are updated together, preserving previous terms.

Suggested states are **Submitted, Under review, Awaiting agreement, Approved, Rejected, Withdrawn, and Expired**.

A pending extension does not automatically override a later booking. An extension should not make an uninterrupted stay appear completed solely because the original end date has passed.

**Open decision:** Whether an approved extension amends the existing agreement or creates a linked new agreement, and when staff must be physically present rather than coordinating remotely.

## 15. Reviews of apartments and people

### 15.1 Core review experience

**Confirmed direction:** After finishing a contract or living period, eligible tenants can review the apartment and the roommates or housemates they actually lived with.

These are separate review subjects:

| Subject | Suggested feedback areas |
| --- | --- |
| Apartment | Condition, listing accuracy, facilities, cleanliness on arrival, and noise |
| Housemate | Communication, respect for shared spaces, cleanliness, and agreed household expectations |
| Roommate | The housemate areas, with context that the people also shared a bedroom |

Apartment conditions and individual behavior should not be combined into one unexplained score.

### 15.2 Eligibility

**Proposed rules:**

- Apartment reviews require a recorded stay in that apartment.
- Reviews of people require an overlapping actual stay in the same apartment; shared-bedroom context requires overlap in the same room.
- A cancelled application, viewing, or contract with no occupancy does not establish a completed living experience.
- Users cannot review themselves.
- Review context should identify the relevant stay without publicly revealing exact private occupancy dates.
- Recorded eligibility establishes the relationship to the stay; it does not prove every statement in the review.

Example: Ahmed lives in an apartment from September to December, Omar from November to February, and Ali arrives in January. Ahmed shared the apartment with Omar, but not Ali. Ahmed must not become eligible to review Ali merely because both rented the same apartment at different times.

### 15.3 Review lifecycle

**Proposed detail:** Notify eligible reviewers after the stay, collect structured ratings and optional comments, and permit a response from the reviewed party. Preserve the distinction between the original feedback and a later reply or correction.

Reports and blocks are deferred, including their detailed review-dispute workflows. The review design should leave room for moderation and appeals later.

**Open decisions:**

- Whether only the reviewer's stay must end or both people's stays must end.
- Whether a minimum overlap period is required.
- How early move-outs become eligible.
- Whether a review is allowed once per stay and subject, and how repeat stays are handled.
- The submission window, editing policy, and immediate versus delayed publication.
- Whether reviews apply to the apartment generally or also carry room-specific context.

## 16. Maintenance requests and service integration

**Confirmed direction:** Tenants can submit maintenance requests, which are forwarded to an external service provider through an integration.

**Proposed workflow:**

1. The tenant identifies the apartment, room, or shared facility involved.
2. They describe the issue and optionally attach photos.
3. Staff review the request and coordinate any required authorization.
4. The request is forwarded to the provider.
5. Service progress is reflected in the platform.
6. Completion is recorded, with a way to reopen an unresolved issue.

Suggested states are **Submitted, Under review, Awaiting authorization, Forwarded, Scheduled, In progress, Completed, and Cancelled**.

Creating a local request is not proof that the provider received it. The product should show forwarding failures or missing confirmation. A maintenance request only affects rental availability if the affected accommodation is explicitly taken out of service.

**Open decisions:** Provider choice, integration capabilities, service areas, responsibility for costs, who authorizes work, and how completion is confirmed. A simulated provider is a suitable proposed course-demo option if a real integration is unavailable.

## 17. Profiles and honors

**Confirmed direction:** Users have profiles and honors.

Profiles can present identity information appropriate to the audience, a short introduction, living preferences, and relevant experience. Student profiles add university and study information; other users may optionally share workplace-related information.

**Proposed interpretation of honors:** Badges recognizing clearly defined achievements, such as a completed stay or consistent positive feedback across eligible reviews. Their names, thresholds, expiry, and removal rules remain undecided.

Keep these signals distinct:

- **Verification:** A specific fact or property check was completed.
- **Review feedback:** Other eligible users reported their experience.
- **Honor:** The user met a published platform criterion.

An honor should not imply guaranteed trustworthiness, and commercial promotion should not buy a review score or verification status.

## 18. Apartment activity dashboards

**Confirmed direction:** Apartments have an activity dashboard.

**Proposed dashboard content:**

- Current and upcoming occupancy by apartment, room, or shared capacity.
- Pending applications, proposals, and extension requests.
- Scheduled viewings, move-ins, and move-outs.
- Verification work and maintenance status.
- Reviews and feedback trends.
- Listing interest and conversion to confirmed rentals, if these events are tracked.

The landlord sees activity relevant to their apartments; staff see assigned operational work; admins see platform-level oversight. Tenants may receive a smaller stay view with their agreement, requests, and relevant household information.

Metrics must have defined meanings. For example, occupancy can be measured by apartment, room, or shared-room place; these measures should not be mixed.

## 19. Business and operating model

### 19.1 Revenue

**Confirmed direction:** Advertisements and commissions on rentals.

| Revenue source | Proposed implementation | Decisions still required |
| --- | --- | --- |
| Rental commission | Record a platform charge associated with a qualifying confirmed rental | Who pays, amount or rate, calculation basis, collection point, cancellations, and extensions |
| Advertisements | Clearly labeled promotional placements relevant to users | Advertiser eligibility, placement, pricing, and whether promoted listings are supported |

Tracking a commission does not require the first version to process online payments. Payment collection and settlement arrangements remain open.

### 19.2 Staff as part of the service

Verification, accompanying viewings, mediation, and extension handling require staff time. The platform should therefore support assignments, schedules, work status, and handover between staff.

**Proposed operating approach:** Begin in a manageable geographic area, then expand when staffing capacity supports it. Evaluate commission income against the cost of visits and coordination. These are business design suggestions, not settled launch commitments.

## 20. Representative user journeys

### A. Student searching for a private room

The student adds their campus and preferences, searches available rooms for the required dates, checks the household and eligible reviews, and requests a staff-accompanied viewing. Staff coordinate an application and offer. Once the agreement is confirmed, availability is reserved. After the recorded stay ends, the student can submit eligible accommodation and housemate reviews.

### B. Non-student renting an entire apartment

The customer searches for a whole apartment near work, reviews costs and verification information, and proceeds through staff-mediated viewing and rental steps. The confirmed booking prevents incompatible room bookings during the same period.

### C. Landlord responding to a housing-wanted post

A landlord sees a suitable request and submits a proposal through the platform. Staff relay it to the customer. If interested, the customer follows the same application and contract process as someone who found the listing through search.

### D. Tenant extending a stay and requesting maintenance

A tenant requests an extension while also reporting an appliance issue. Staff coordinate each request independently. The extension changes availability only after approval; the maintenance request is forwarded to a provider and tracked to resolution.

## 21. Proposed delivery sequence

This sequence organizes implementation without removing anything from the long-term vision.

| Stage | Focus |
| --- | --- |
| 1 — Complete rental journey | Profiles and roles, listings, staff verification, basic search, viewings, mediated communication, applications, contracts, calendar, notifications, and eligible reviews |
| 2 — Discovery and operational depth | University and housemate filters, housing-wanted posts, landlord proposals, extensions, activity dashboards, and maintenance integration |
| 3 — Refinement and expansion | Honors, richer analytics, advertising management, commission collection integrations, and selected AI capabilities |

Define the availability rules for all three rental formats early. The team may implement and demonstrate one format first, but expanding to shared-room capacity should be planned rather than treated as a cosmetic listing change.

Reports and blocks remain recognized future work, with detailed requirements deliberately deferred for now.

## 22. Future AI and additional features

These are **optional extensions**, not current delivery commitments.

| Extension | How it builds on the product |
| --- | --- |
| Conversational housing search | Converts an Arabic or English request into budget, dates, location, university, and housing preferences |
| Compatibility explanations | Explains agreements and differences between voluntarily supplied living preferences |
| Apartment review summaries | Summarizes recurring feedback with links to supporting reviews and their dates |
| Listing assistant | Helps landlords write descriptions and identify missing information before staff verification |
| Maintenance intake assistant | Organizes descriptions and photos into a clearer service request |
| Saved searches and vacancy alerts | Notifies users when accommodation matching their requirements becomes available |
| Shared shortlist and group applications | Helps people find accommodation together, subject to defined booking rules |
| Move-in and move-out records | Records room condition and furniture to support the stay history |
| Shared expenses and household tasks | Adds tools for daily shared living after move-in |

AI-generated descriptions and explanations must use available information, acknowledge missing facts, and leave approval of rental terms and calendar changes to the normal workflow. AI does not replace staff property verification or determine whether a user is a trustworthy person.

## 23. Database-project relevance and demo data

The application provides meaningful database work through changing availability, shared capacity, temporal overlap, rental histories, permissions, request states, and searchable housing preferences. Conceptual subjects already include users, apartments, rooms, universities, applications, contracts, viewings, extensions, reviews, maintenance, housing-wanted posts, proposals, messages, notifications, and staff assignments.

This supports the course requirement of at least ten meaningful entities without fixing the final schema here. The team should confirm how the instructor counts entities and develop the model from approved requirements.

**Proposed demo-data strategy:** Generate coherent activity rather than unrelated rows. Create apartments and capacities, simulate applications and viewings, confirm non-conflicting contracts, record stays and extensions, and generate reviews only where eligibility exists.

Useful demonstration cases include:

- Two applicants competing for the last available place.
- An extension conflicting with a future reservation.
- A whole-apartment request overlapping an existing room rental.
- Two tenants who lived in the same apartment at different times and therefore cannot review one another.
- A shared room reaching its occupancy limit.
- A cancelled contract with no actual stay.
- A maintenance request that cannot be delivered to the external provider.

Real operational data would later come from landlords' listings, users' preferences and requests, staff checks, recorded rentals, and completed-stay reviews. Generated data demonstrates functionality and performance; it does not establish real-world matching accuracy or market demand.

## 24. Open decisions register

| ID | Decision | Why it matters |
| --- | --- | --- |
| D01 | Can one user be a student, landlord, staff member, or admin in combination? | Determines permissions and profile behavior |
| D02 | Can a property switch or advertise between whole and shared modes? | Determines listing and calendar conflicts |
| D03 | Does shared-room rental allocate a named bed or capacity place? | Determines what is reserved |
| D04 | Can one application include multiple occupants? | Determines group rentals and who receives review eligibility |
| D05 | Who approves publication, rental confirmation, and extensions? | Defines staff, landlord, and customer responsibilities |
| D06 | Which event reserves accommodation, and are temporary holds allowed? | Prevents inconsistent availability |
| D07 | What records actual move-in, move-out, completion, and early departure? | Determines occupancy history and reviews |
| D08 | Which person's stay must end before a housemate review is allowed? | Defines the core review rule |
| D09 | What are review limits, visibility, publication, and editing rules? | Determines the review lifecycle |
| D10 | How are resident information and customer-to-customer communication controlled? | Defines housemate discovery and privacy |
| D11 | How does staff involvement differ between viewings and extensions? | Defines workload and physical attendance |
| D12 | What does apartment verification cover, and when is it repeated? | Makes verification meaningful and clear |
| D13 | How is campus proximity measured? | Determines search behavior and integration needs |
| D14 | Which maintenance provider is used, and who authorizes and pays for work? | Determines integration and service workflow |
| D15 | How are commissions and advertisements priced and collected? | Defines the revenue process |
| D16 | What earns an honor, and when does it expire or get removed? | Prevents ambiguous reputation signals |

## 25. Document revision guide

When updating this brief:

1. Record decisions by ID and update the affected feature sections.
2. Move an idea from proposed to confirmed only after the team adopts it.
3. Keep optional features separate from release commitments.
4. Check changes against availability, staff responsibilities, and review eligibility.
5. Develop the ERD and detailed requirements after the main business rules are sufficiently stable.

| Version | Date | Change |
| --- | --- | --- |
| 0.1 | 14 October 2026 | Initial consolidated concept, including whole apartments, private and shared rooms, staff mediation, student features, and stay-based reviews |
