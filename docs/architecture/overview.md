# Architecture overview

## Shape

One NestJS application and deployment unit, nine core business modules, one shared technical platform, and one PostgreSQL database. Internal calls use Nest providers and facades, not HTTP between modules. Database-access tooling remains undecided.

```text
HTTP client
  -> feature controller
  -> feature service / complex use case
  -> feature repository
  -> PostgreSQL adapter (not implemented)
```

## Boundaries

Each business module assembles its internal Nest modules. Identity, Operations, Properties, Rentals, Viewings, Reviews, Communication, and Maintenance export facades. Facades have no operations until a real consumer needs them. Discovery currently has no exported API. A separate abstract `*.api.ts` contract is deferred until needed.

Put cross-module input/output types in `public/`. The name is a convention, not TypeScript privacy. Architecture tests support it by checking source imports.

## Internal features

Every internal module registers a controller, service, and repository. Services receive repositories; controllers receive services. Empty repositories have no persistence behavior. Controllers have prefixes but no handlers. The only implemented route is `GET /api/v1/health`.

`dto/`, `domain/`, and `ports/` are optional extension points. The primary partition is controller/service/repository. Database access is implemented directly in the repository; there is no separate persistence folder. Do not create extra layers until an implemented operation needs them.

## Ownership

- **Platform (Notifications)**: Owns in-app `NOTIFICATION` storage and read/query endpoints; consumes decoupled domain events.
- **Identity**: Owns base user accounts, authentication guards, role subtypes (`STUDENT`, `LANDLORD`, `STAFF`, `MODERATOR`, `ADMIN`), and academic directory (`UNIVERSITY`, `CAMPUS`).
- **Operations**: Owns `STAFF_ASSIGNMENTS` and staff scheduling. Decoupled and cycle-free via polymorphic task types.
- **Properties**: Owns inventory (`APARTMENT`, `ROOM`, `AMENITIES`, `NEAR`), verification inspections, and published `LISTING`s.
- **Rentals**: Owns `CALENDAR_ENTRY` availability engine, `RENTAL_APPLICATION`, `RENTAL_CONTRACT`, `STAY` overlaps, `EXTENSION_REQUEST`, and the landlord intake queue.
- **Viewings**: Owns `VIEWING_REQUEST` and `VIEWING_APPOINTMENT` scheduling.
- **Discovery**: Combines Properties, Rentals, and Identity for multi-criteria search, housemate matching, housing-wanted `POST`s, and landlord `PROPOSAL`s.
- **Reviews**: Owns `PROPERTY_REVIEW` and `PERSON_REVIEW` eligibility verification and publication.
- **Communication**: Owns mediated `CONVERSATION` threads and `MESSAGES`. Enforces customer-staff and landlord-staff segregation (customer and landlord never share a thread).
- **Maintenance (Deferred)**: Owns `MAINTENANCE_REQUEST` filed under active contracts and routes tasks to Operations.

Properties must not depend on Rentals. Inventory edits affecting active commitments need an explicit orchestration workflow; never silently reduce reserved capacity.

## Transactions

Confirmation, cancellation, and extension paths must share an explicit PostgreSQL transaction/locking strategy. Implement it with the chosen adapter; no no-op transaction runner is provided.

## Verification

Unit tests live alongside behavior. Architecture tests check source dependencies; HTTP tests boot the application. Add real-PostgreSQL tests under `test/integration/` when persistence exists. Current tests do not establish booking correctness.

## Official references

- [Nest modules](https://docs.nestjs.com/modules)
- [Nest providers](https://docs.nestjs.com/providers)
- [Custom providers](https://docs.nestjs.com/fundamentals/custom-providers)
- [Nest testing](https://docs.nestjs.com/fundamentals/testing)
- [Detailed Module Dependencies](file:///C:/Users/moham/.gemini/antigravity/worktrees/nuzulna-backend/refine_module_architecture/docs/architecture/module-dependencies.md)
