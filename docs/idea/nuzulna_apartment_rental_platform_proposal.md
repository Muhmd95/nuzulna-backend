# Project Proposal: Nuzulna Apartment Rental Platform

**Institution:** Cairo University - Faculty of Engineering  
**Department:** Computer Engineering Department  
**Course:** Introduction to Database Systems (SEM)  
**Team Number:** 9  
**Date:** 16/10/2026  

---

## Team Information

### Team Members
| Name | SEC | B.N |
| :--- | :---: | :---: |
| محمد اسامه اسماعيل | 2 | 91250606 |
| محمود فتحي علي | 2 | 91250704 |
| محمد مدحت سعيد | 2 | 91250672 |
| محمود محمد احمد | 2 | 91250706 |

### Contact Information
* **Email 1:** mohamed.tealeb05@eng-st.cu.edu.eg
* **Email 2:** mahmoud.mohamed062@eng-st.cu.edu.eg
* **Email 3:** mohamed.mohamed066@eng-st.cu.edu.eg
* **Email 4:** mahmoud.mohamed08@eng-st.cu.edu.eg

---

## 1. Proposed Project Description

The proposed system is an apartment rental ecosystem for Egypt that connects accommodation seekers with landlords through a managed, staff-mediated process. It supports entire apartments, private rooms in shared apartments, and places in shared rooms. It serves both students and non-students, with a particular focus on university students studying away from home. Customers can search for accommodation and housemates, publish housing requirements, and receive suitable landlord proposals through the platform. Staff verify accommodation descriptions, coordinate viewings, and mediate rental-related communication; customers do not contact landlords directly through the intended service flow.

The central feature is separate feedback about the accommodation and the people a tenant actually lived with. Review eligibility follows a completed contract or recorded living period. Applications, contracts, extensions, and apartment calendars connect the rental journey to dates and shared capacity. The product vision also includes maintenance requests forwarded to an external provider, profiles, honors, notifications, and apartment activity dashboards. Intended revenue comes from advertisements and rental commissions.

---

## 2. System Users & Core Operating Rules

### System Users
| User Type | Purpose |
| :--- | :--- |
| **Customer (including Student)** | Searches for housing or housemates, requests rentals, and manages a stay. Students add university and study information. |
| **Landlord** | Owns apartments, provides listing information, proposes accommodation, and participates in rental decisions through staff. |
| **Staff** | Verifies properties, mediates communication, coordinates viewings, and handles assigned operational requests. |
| **Admin** | Manages users, listings, staff operations, and platform configuration. |

> **Note:** A customer can be a normal user or a student. These types of users will be modeled as extensions of the main user in separate tables.

### Core Operating Rules
| ID | Requirement | Specification |
| :---: | :--- | :--- |
| **B01** | Availability and capacity | Confirmed contracts reserve accommodation. Whole-apartment and room allocations cannot conflict for overlapping dates. Shared-room rentals must respect capacity; viewings do not reserve accommodation. |
| **B02** | Agreed terms | Listing changes must preserve the terms of existing rental agreements. |
| **B03** | Staff mediation and reviews | Customer-to-landlord communication is mediated by staff. Property and people reviews are separate; proposed eligibility for reviewing people uses actual overlapping stays. |

---

## 3. Functionalities by User Type

### Customer (including Student)
| ID | Requirement | Specification |
| :---: | :--- | :--- |
| **C01** | Maintain a profile | Manage personal and living preference information. Students add university and study information; profiles also present honors. |
| **C02** | Search accommodation | Find whole apartments, private rooms, or shared-room places for the required dates, budget, and location, including university-oriented discovery. |
| **C03** | Discover housemates | Find people using university, workplace or work context, and living preferences. Detailed matching filters remain proposed. |
| **C04** | Publish housing needs | Publish housing-wanted posts and consider landlord proposals relayed through the platform or staff. Detailed post states remain proposed. |
| **C05** | Communicate through staff | Discuss accommodation and rental requests with assigned staff and receive relevant updates. Customers do not contact landlords directly. |
| **C06** | Request viewings | Request accommodation viewings and follow their progress with staff participation. Scheduling and rescheduling details follow the proposed workflow. |
| **C07** | Apply to rent and manage the agreement | Submit a rental application for a period, follow its progress, and view the resulting contract and stay. Formal offers are proposed. |
| **C08** | Request an extension | Request a longer stay and follow the staff-mediated process. Approval checks availability and updates the agreement and calendar. |
| **C09** | Request maintenance | Report an accommodation issue and track its progress through staff and the external service provider. |
| **C10** | Review the rental experience | Submit reviews after an eligible contract or living period. |

### Landlord
| ID | Requirement | Specification |
| :---: | :--- | :--- |
| **L01** | Supply and submit apartment listings | Add apartments and provide information for publication. Proposed details include formats, prices, availability, photos, facilities, and rules; final publication authority remains open. |
| **L02** | Participate in verification | Work with staff checking accommodation against its description. Correcting inaccuracies and re-verification follow the proposed publication workflow. |
| **L03** | Respond to housing-wanted posts | Submit suitable accommodation proposals through the platform. Staff or the platform relay them to customers without unrestricted direct contact. |
| **L04** | Communicate with staff | Discuss listings, proposals, customer questions, and rental requests through staff mediation. |
| **L05** | Coordinate property access for viewings | Under the proposed workflow, coordinate access and suitable viewing arrangements with staff; a viewing does not reserve accommodation. |
| **L06** | Participate in rental and extension decisions | Coordinate requested terms and responses through staff. Final approval responsibilities and required confirmations remain open. |
| **L07** | View apartment activity | Use the apartment activity dashboard for owned properties. Proposed content includes occupancy, requests, viewings, verification, maintenance, and feedback. |

### Staff
| ID | Requirement | Specification |
| :---: | :--- | :--- |
| **S01** | Handle assigned work | Manage assigned operational requests, schedules, work status, and handover between staff as part of the service. |
| **S02** | Verify apartments | Check that accommodation matches its description. Recording findings and requesting corrections form part of the proposed verification workflow. |
| **S03** | Mediate communication | Relay questions, responses, proposals, and decisions between landlords and customers through platform conversations. |
| **S04** | Coordinate and participate in viewings | Arrange viewings with customers and landlords and participate in the visit process. Accompaniment and outcome recording follow the proposed workflow. |
| **S05** | Handle accommodation proposals | Under the proposed workflow, check and relay landlord proposals responding to housing-wanted posts and coordinate interested customers' next steps. |
| **S06** | Coordinate rental applications and agreements | Coordinate landlord responses and changes to requested terms. Formal offers and exact contract approval responsibilities remain proposed or open. |
| **S07** | Handle extension requests | Coordinate availability, revised terms, and the required approvals. Exact physical attendance requirements and agreement amendment remain open. |
| **S08** | Coordinate maintenance | Under the proposed workflow, review maintenance requests, coordinate authorization, forward them to the provider, and follow progress or forwarding failures. |
| **S09** | View assigned operational activity | Use the proposed staff dashboard to follow assigned work, rental activity, scheduled viewings, verification work, and maintenance status. |

### Admin
| ID | Requirement | Specification |
| :---: | :--- | :--- |
| **A01** | Manage users | Exercise the documented additional permissions for platform user management. Role combinations and detailed permissions remain open. |
| **A02** | Manage listings | Provide platform-level listing management. The authority to approve publication and the exact verification rules remain open. |
| **A03** | Manage staff operations | Oversee staff operations, including the documented need for assignments, schedules, work status, and handover. |
| **A04** | Manage platform configuration | Manage platform configuration within the admin role. Individual settings and permission boundaries have not been specified. |
| **A05** | Oversee platform activity | Use the proposed admin dashboard for platform-level oversight. Detailed metrics and richer analytics are still to be defined. |

### Role and Workflow Boundaries
Whether one person can hold several user categories is currently undecided. Staff and admin permissions, publication approval, rental confirmation, and extension processes will be further discussed and refined.

---

## 4. Proposed Real-World Entities

The following entities are derived from the project brief:

| Entity | What it represents |
| :--- | :--- |
| **User** | A platform participant, with the documented conceptual extensions for Student, Landlord, Staff, and Admin. Tenant describes participation in a rental. |
| **Apartment** | A landlord-owned property that may be offered as a whole or provide private and shared rooms. |
| **Room** | A bedroom within an apartment, including privately rented rooms and rooms with shared occupancy capacity. |
| **University** | A university used in student profiles, campus-oriented housing discovery, and housemate search. |
| **Housing Wanted Post** | A published housing need describing the customer's desired accommodation and stay requirements. |
| **Accommodation Proposal** | A landlord's proposed option responding to a housing-wanted post, relayed through staff or the platform. |
| **Viewing Request** | A request to visit accommodation, with its appointment, staff involvement, and progress through viewing states. |
| **Rental Application** | A customer's request to rent specified accommodation for a particular period, before a confirmed rental arrangement. |
| **Rental Contract** | The agreed rental arrangement, preserving its terms, life-cycle, and distinction between planned dates and actual occupancy. |
| **Extension Request** | A tenant's request to extend a stay, including its progress and the approval that may change reserved dates. |
| **Reviews** | Feedback about accommodation or a person the reviewer actually lived with. The subjects and their eligibility remain distinct. |
| **Maintenance Request** | A tenant-reported accommodation issue tracked through staff coordination and external provider integration. |
| **Message** | A platform communication used in the staff-mediated conversation about a listing or operational request. |
| **Notification** | An update informing a relevant user about requests, appointments, contracts, extensions, maintenance, or review eligibility. |
| **Staff Assignment** | An operational allocation of work to staff, supporting responsibility, schedules, work status, and handover. |
| **Apartment Calendar** | Shows availability and occupancy for each apartment. |