# Architecture overview

## Shape

One NestJS application and deployment unit, nine core business modules, one shared technical platform, and one PostgreSQL database. Internal calls use Nest providers and facades, not HTTP between modules. Repositories query PostgreSQL via `pg`; Prisma is used only as the SQL migration runner.

```text
HTTP client
  -> feature controller
  -> feature service / complex use case
  -> feature repository
  -> PostgreSQL (`pg`)
```

## Boundaries

Each business module assembles its internal Nest modules. Identity, Operations, Properties, Rentals, Viewings, Reviews, Communication, and Maintenance export facades. Facades have no operations until a real consumer needs them. Discovery currently has no exported API. A separate abstract `*.api.ts` contract is deferred until needed.

Put cross-module input/output types in `public/`. The name is a convention, not TypeScript privacy. Architecture tests support it by checking source imports.

## Internal features

Every internal module registers a controller, service, and repository. Services receive repositories; controllers receive services. Empty repositories have no persistence behavior. Controllers have prefixes but no handlers. The only implemented route is `GET /api/v1/health`.

`dto/`, `domain/`, and `ports/` are optional extension points. The primary partition is controller/service/repository. Database access is implemented directly in the repository; there is no separate persistence folder. Do not create extra layers until an implemented operation needs them.

## Ownership

- **Platform (Notifications)**: Owns in-app `NOTIFICATION` behavior (planned in ERD; no table migrated yet) and consumes decoupled domain events.
- **Identity**: Owns `users`, `profiles`, `profile_languages`, credentials/OAuth/sessions/tokens (`user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`), role subtypes (`landlords`, `staff`, `moderators`, `admins`), and the academic directory (`universities`, `campuses`). `students` was dropped in migration `0010`.
- **Operations**: Owns `staff_assignments` and `assignment_events`. Decoupled and cycle-free via `concern_code`; referenced via `assignment_id` FKs on domain request tables.
- **Properties**: Owns inventory (`apartments`, `apartment_photos`, `rooms`, `amenities`, `apartment_amenities`), verification workflow (`verification_requests`, `apartment_verifications`), and `listings`. (`NEAR` campus proximity is in the ERD and planned for a later migration.)
- **Rentals**: Owns `rental_applications`, `contracts`, `contract_events`, `extension_requests`, and the landlord intake queue. Availability and co-living overlap checks are computed directly from `contracts` (`calendar_entries` and `stays` were removed from scope).
- **Viewings**: Owns `viewing_requests` and `viewing_appointments` scheduling.
- **Discovery**: Combines Properties, Rentals, and Identity for multi-criteria search and preference matching; owns `HOUSE_WANTING_POST` and `PROPOSAL` in the ERD (no tables migrated yet).
- **Reviews**: Owns standalone `property_reviews` and `person_reviews` (the `reviews` superclass and `reviewer_id` were dropped in migration `0009`). Eligibility and author/property resolution join through `contracts` -> `rental_applications` -> `listings`.
- **Communication**: Empty scaffold left in place for potential future use (removed from current ERD; 0 tables in DB).
- **Maintenance**: Empty scaffold left in place for potential future use (removed from current ERD; 0 tables in DB).

Properties must not depend on Rentals. Inventory edits affecting active commitments need an explicit orchestration workflow; never silently reduce reserved capacity.

## Transactions

Confirmation, cancellation, and extension paths must share an explicit PostgreSQL transaction/locking strategy using `pg` transactions.

## Verification

Unit tests live alongside behavior. Architecture tests check source dependencies; HTTP tests boot the application. Database schema/constraint tests live in `test/database/` (`npm run test:db`), and future persistence tests belong under `test/integration/`. Current tests do not establish booking correctness.

## Official references

- [Nest modules](https://docs.nestjs.com/modules)
- [Nest providers](https://docs.nestjs.com/providers)
- [Custom providers](https://docs.nestjs.com/fundamentals/custom-providers)
- [Nest testing](https://docs.nestjs.com/fundamentals/testing)
- [Detailed Module Dependencies](module-dependencies.md)
