# Nuzulna Backend — Module Dependency Architecture

> **Status:** Grounded against `test/support/module-boundaries.ts`, `src/modules/`, `src/platform/`, `prisma/schema.prisma`, and all **37 PostgreSQL migrations** (`20261123000001` through `20261220001500_drop_universities_campuses_admin_permission`).

---

## 1. Module Dependency DAG

```mermaid
flowchart TD
    %% Layers
    subgraph Top ["Platform Operations & Backoffice"]
        ADMIN["Admin\n(management, dashboard)"]
    end

    subgraph Feature ["Consumer & Feature Modules"]
        DISC["Discovery\n(search, matching, posts, proposals)"]
        REV["Reviews\n(property-reviews, people-reviews)"]
        MAINT["Maintenance (scaffold)"]
        COMM["Communication (scaffold)"]
    end

    subgraph Core ["Core Transactional Domain"]
        RENT["Rentals\n(applications, contracts, extensions, viewings)"]
        PROP["Properties\n(inventory, listings, verification, tours)"]
    end

    subgraph Support ["Operations & Identity Foundation"]
        OPS["Operations\n(assignments, schedules)"]
        ID["Identity\n(auth, users)"]
    end

    subgraph Tech ["Shared Platform (src/platform/)"]
        PLAT["configuration | database (Prisma+pg) | http\nlogger | telemetry | rate-limit\ncloudinary | mailer | notifications (Ably)"]
    end

    %% Admin
    ADMIN --> ID
    ADMIN --> OPS
    ADMIN --> PROP
    ADMIN --> RENT
    ADMIN --> DISC
    ADMIN --> REV

    %% Consumer & Feature
    DISC --> PROP
    DISC --> RENT
    DISC --> ID
    REV --> RENT
    REV --> PROP
    REV --> ID
    MAINT --> RENT
    MAINT --> OPS
    MAINT --> ID
    COMM --> ID
    COMM --> OPS

    %% Core
    RENT --> PROP
    RENT --> ID
    RENT --> OPS
    PROP --> ID
    PROP --> OPS

    %% Support
    OPS --> ID
```

*`src/platform/` and `src/shared/` are globally available technical layers and have zero imports from `src/modules/`.*

---

## 2. Dependency Summary Matrix

| Module | Allowed Outgoing Dependencies | Exported Facade | Internal Slices | Tables | Routes | Status |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| **`Platform`** | *(none)* | — | `configuration`, `database`, `http`, `logger`, `telemetry`, `rate-limit`, `cloudinary`, `mailer`, `notifications` | 1 | 5 *(+`/health`)* | Live |
| **`Identity`** | *(none)* | `IdentityFacade` | `auth`, `users` | 11 | 28 | Live |
| **`Operations`** | `Identity` | `OperationsFacade` | `assignments`, `schedules` | 2 | 17 | Live |
| **`Properties`** | `Identity`, `Operations` | `PropertiesFacade` | `inventory`, `listings`, `verification`, `tours` | 10 | 48 | Live |
| **`Rentals`** | `Properties`, `Identity`, `Operations` | `RentalsFacade` | `applications`, `contracts`, `extensions`, `viewings` | 6 | 45 | Live |
| **`Discovery`** | `Properties`, `Rentals`, `Identity` | *(none)* | `search`, `matching`, `posts`, `proposals` | 2 | 15 | Live |
| **`Reviews`** | `Rentals`, `Properties`, `Identity` | `ReviewsFacade` | `property-reviews`, `people-reviews` | 2 | 16 | Live |
| **`Communication`** | `Identity`, `Operations` | `CommunicationFacade` *(empty)* | `conversations`, `messages` | 0 | 0 | Scaffold |
| **`Maintenance`** | `Rentals`, `Operations`, `Identity` | `MaintenanceFacade` *(empty)* | `requests` | 0 | 0 | Scaffold |
| **`Admin`** | `Identity`, `Operations`, `Properties`, `Rentals`, `Discovery`, `Reviews` | *(none)* | `management`, `dashboard` | 0 *(views/fns)* | 24 | Live |

**Totals:** 34 tables, 2 Prisma-mapped views (`v_moderator_staff_directory`, `v_admin_staff_overview`), 2 SQL-only dashboard views (`v_admin_dashboard_kpis`, `v_admin_signups_by_day`), 29 enums, and **199 route handlers**.

---

## 3. Module Breakdown & Actual Facade Contracts

### 3.1 `Platform` (`src/platform/`)
- **Sub-modules (9):**
  1. `configuration` — `ConfigurationService`, Zod-validated `env.schema.ts`
  2. `database` — `PrismaService` extending `PrismaClient` via `@prisma/adapter-pg` + `pg.Pool`
  3. `http` — `GlobalExceptionFilter`, Swagger/OpenAPI setup (`openapi.setup.ts`)
  4. `logger` — `AppLoggerModule` (`nestjs-pino`), W3C trace/span correlation, `sanitizeLogPayload`
  5. `telemetry` — OpenTelemetry `NodeSDK` (`tracer.ts`) and `TracingService`
  6. `rate-limit` — `AppThrottlerGuard` (in-memory sliding-window guard, `@Throttle*` / `@SkipThrottle`)
  7. `cloudinary` — `CloudinaryService` & `createImageMulterOptions` (WebP upload/deletion)
  8. `mailer` — `MailerService` (`nodemailer` SMTP transport)
  9. `notifications` — Owns `notifications` table, `NotificationsController` (5 routes), `NotificationsListener` (`EventEmitter2`), `NotificationEventPublisher`, and stateless `Ably.Rest` publishing (`NotificationsRealtimeService`).
- **Database tables:** `notifications` (`20261219211500_notifications`).

### 3.2 `Identity` (`src/modules/identity/`)
- **Role:** Leaf authentication, sessions, Google OAuth, user profiles, and role subtype accounts.
- **Dependencies:** None (`[]`).
- **Database tables (11):** `users`, `profiles`, `profile_languages`, `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`, `landlords`, `staff`, `moderators`, `admins`.
  - *Dropped:* `students` (`0010`), `universities`, `campuses`, and `admin_permission` enum (`20261220001500`).
- **Public exports:** `JwtAuthGuard`, `RolesGuard`, `@Public()`, `@Roles()`, `@CurrentUser()`, `AuthenticatedUser`, and `IdentityFacade`.
- **`IdentityFacade` methods (`src/modules/identity/identity.facade.ts`):**
  - `getProfileForMatching(userId)`
  - `findPublicPeopleKeyset(input)`
  - `getPublicUserSummaries(userIds)`

### 3.3 `Operations` (`src/modules/operations/`)
- **Role:** Staff assignment lifecycle, audit trail, staff directory, and moderator/staff schedules.
- **Dependencies:** `Identity`.
- **Database objects:** `staff_assignments`, `assignment_events`, and view `v_moderator_staff_directory`.
- **Note:** Assignments are created atomically inside domain PostgreSQL functions (e.g. `rentals_assign_*`, `assign_verification_request`) — `OperationsFacade` is read-only.
- **`OperationsFacade` methods (`src/modules/operations/operations.facade.ts`):**
  - `getAssignmentSummary(assignmentId)`
  - `listStaffAssignments(query)`
  - `getStaffAvailability(query)`

### 3.4 `Properties` (`src/modules/properties/`)
- **Role:** Landlord apartment inventory (rooms, photos, amenities), 360° virtual tours, verification workflow, and public listings.
- **Dependencies:** `Identity`, `Operations`. *(Never depends on `Rentals`.)*
- **Database tables (10):** `apartments`, `apartment_photos`, `apartment_tours`, `apartment_tour_assets`, `rooms`, `amenities`, `apartment_amenities`, `verification_requests`, `apartment_verifications`, `listings`.
- **`PropertiesFacade` methods (`src/modules/properties/properties.facade.ts`):**
  - `getListing(listingId)`
  - `getListingViewingDetails(listingId)`
  - `getListingViewingDetailsByIds(listingIds)`
  - `getListingForRental(listingId)`
  - `searchPublicListingsKeyset(input)`
  - `getPublicListingsByIds(listingIds)`
  - `verifyLandlordOwnsApartment(landlordId, apartmentId)`
  - `verifyApartmentExists(apartmentId)`
  - `createAmenity(actor, dto)` / `updateAmenity(actor, amenityId, dto)` / `deleteAmenity(actor, amenityId)`
- **Note:** `apartments.rating` is maintained automatically by PostgreSQL trigger `trg_property_reviews_sync_apartment_rating` (`20261217031500`).

### 3.5 `Rentals` (`src/modules/rentals/`)
- **Role:** Rental applications, viewing requests & appointments, contracts (with availability locking), and contract extensions.
- **Dependencies:** `Properties`, `Identity`, `Operations`.
- **Database tables (6):** `rental_applications`, `contracts`, `contract_events`, `extension_requests` (includes nullable `assignment_id` FK), `viewing_requests`, `viewing_appointments`.
- **Notable schema updates (`20261216213000`–`20261216225500`):**
  - `contracts.contract_terms` altered from `jsonb` to `TEXT`; `actual_move_in`, `actual_move_out`, and `idx_contracts_terms` were dropped.
  - `viewing_requests` unique constraint changed to partial unique index `uq_viewing_requests_open_application` (`WHERE status IN ('pending', 'landlord_approved', 'approved')`).
  - `is_listing_available`, `get_unavailable_listing_ids`, and `trg_contracts_enforce_availability` (`pg_advisory_xact_lock`, SQLSTATE `23P01`) enforce half-open `[planned_start, planned_end)` availability on `status = 'active'` contracts.
- **`RentalsFacade` methods (`src/modules/rentals/rentals.facade.ts`):**
  - `isListingAvailable(listingId, start, end)`
  - `findUnavailableListingIdsInWindow(listingIds, start, end)`
  - `getContractForReview(contractId)`
  - `hasOverlappingCompletedContract(reviewerContractId, reviewedUserId)`

### 3.6 `Discovery` (`src/modules/discovery/`)
- **Role:** Public listing search, housemate matching, housing-wanted posts, and accommodation proposals.
- **Dependencies:** `Properties`, `Rentals`, `Identity`.
- **Database tables (2):** `housing_wanted_posts`, `accommodation_proposals` (`20261212171500`).
- **Facade:** None (leaf consumer).

### 3.7 `Reviews` (`src/modules/reviews/`)
- **Role:** Standalone property reviews and person-to-person co-living reviews with completed-contract eligibility checks.
- **Dependencies:** `Rentals`, `Properties`, `Identity`.
- **Database tables (2):** `property_reviews`, `person_reviews`.
- **Rating cache sync:** Maintained by PostgreSQL triggers `trg_property_reviews_sync_apartment_rating` and `trg_person_reviews_sync_profile_rating` (`20261217031500`).
- **`ReviewsFacade` methods (`src/modules/reviews/reviews.facade.ts`):**
  - `getApartmentRatingSummary(apartmentId)`
  - `getUserRatingSummary(userId)`

### 3.8 `Admin` (`src/modules/admin/`)
- **Role:** Top-level super-admin console for user moderation, staff/moderator/admin provisioning, catalog amenities (via `PropertiesFacade`), platform KPIs, and statistical reports.
- **Dependencies:** `Identity`, `Operations`, `Properties`, `Rentals`, `Discovery`, `Reviews`.
- **Database objects:** No owned tables; queries `v_admin_staff_overview`, `v_admin_dashboard_kpis`, `v_admin_signups_by_day`, and three reporting SQL functions (`20261217160000`).

### 3.9 `Communication` & `Maintenance` (Empty Scaffolds)
- `src/modules/communication/` (`conversations`, `messages`) and `src/modules/maintenance/` (`requests`) exist as empty controller/service/repository/facade scaffolds with 0 routes and 0 database tables.
