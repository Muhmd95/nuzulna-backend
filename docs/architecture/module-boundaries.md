# Module Boundaries

Boundaries are enforced by [test/support/module-boundaries.ts](../../test/support/module-boundaries.ts) and executed via `npm run test:architecture` (`test/architecture/module-boundaries.spec.ts`).

## Allowed Dependency Graph

```text
Identity       -> (none)
Operations     -> Identity
Properties     -> Identity, Operations
Rentals        -> Properties, Identity, Operations
Discovery      -> Properties, Rentals, Identity
Reviews        -> Rentals, Properties, Identity
Communication  -> Identity, Operations
Maintenance    -> Rentals, Operations, Identity
Admin          -> Identity, Operations, Properties, Rentals, Discovery, Reviews
```

`Viewings` is no longer a top-level module; it lives inside `src/modules/rentals/internal/viewings/` (`20261216225500_viewings_in_rentals`). The graph is strictly acyclic (`findCycles` fails the architecture test on any cycle).

## Export Rules

A business module may only expose:
- `<module>.module.ts`
- `<module>.facade.ts`
- `public/*` (shared DTOs, decorators, and cross-module TypeScript types)

Cross-module imports targeting another module's `internal/*` fail `npm run test:architecture`.

Active facades with implemented methods:
- `IdentityFacade`
- `OperationsFacade`
- `PropertiesFacade`
- `RentalsFacade`
- `ReviewsFacade`

`CommunicationFacade` and `MaintenanceFacade` remain empty scaffolds. `Discovery` and `Admin` expose no facade.

## Technical Code Rules

- `src/platform/` and `src/shared/` must never import `src/modules/`.
- Relative imports must end with `.js` (NodeNext ESM); `src/` and `@/` path aliases are forbidden.
- Non-literal dynamic imports (`import(variable)` / `require(variable)`) are rejected by the boundary analyzer.
- Decoupled side effects (notifications) flow through `EventEmitter2` (`NotificationEventPublisher` in `src/platform/notifications/`), keeping business modules free of circular imports to `NotificationsService` or Ably.

## Data Ownership (37 Migrations, 34 Tables)

Table ownership follows the owning module (as of `20261220001500_drop_universities_campuses_admin_permission`):

| Owner | Tables | Count |
| --- | --- | :---: |
| `Platform/notifications` | `notifications` | 1 |
| `Identity` | `users`, `profiles`, `profile_languages`, `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`, `landlords`, `staff`, `moderators`, `admins` | 11 |
| `Operations` | `staff_assignments`, `assignment_events` *(+ view `v_moderator_staff_directory`)* | 2 |
| `Properties` | `apartments`, `apartment_photos`, `apartment_tours`, `apartment_tour_assets`, `rooms`, `amenities`, `apartment_amenities`, `verification_requests`, `apartment_verifications`, `listings` | 10 |
| `Rentals` | `rental_applications`, `contracts`, `contract_events`, `extension_requests`, `viewing_requests`, `viewing_appointments` | 6 |
| `Discovery` | `housing_wanted_posts`, `accommodation_proposals` | 2 |
| `Reviews` | `property_reviews`, `person_reviews` | 2 |
| `Admin` | *(no tables; uses `v_admin_staff_overview`, `v_admin_dashboard_kpis`, `v_admin_signups_by_day`, and 3 report functions)* | 0 |
| `Communication` | *(empty scaffold)* | 0 |
| `Maintenance` | *(empty scaffold)* | 0 |

**Total: 34 tables** across 37 SQL migrations (`20261123000001` through `20261220001500`).

Dropped legacy entities: `students` (`0010`), `reviews` superclass (`0009`), `universities`, `campuses`, and `admin_permission` enum (`20261220001500`).

Do not move tables or query another module's internal repository directly. Use its facade or SQL contract defined by its migrations.
