# Architecture overview

## Shape

One NestJS application and deployment unit, six business modules, and one planned
PostgreSQL database. Internal calls use Nest providers, not HTTP between modules.
Database-access tooling remains undecided.

```text
HTTP client
  -> feature controller
  -> feature service / complex use case
  -> feature repository
  -> PostgreSQL adapter (not implemented)
```

## Boundaries

Each business module assembles its internal Nest modules. Identity, Properties,
Viewings, Rentals, and Reviews export a facade. Facades have no operations until a
real consumer needs them. Discovery currently has no exported API. A separate
abstract `*.api.ts` contract is deferred until needed.

Put cross-module input/output types in `public/`. The name is a convention, not
TypeScript privacy. Architecture tests support it by checking source imports.

## Internal features

Every internal module registers a controller, service, and repository. Services
receive repositories; controllers receive services. Empty repositories have no
persistence behavior. Controllers have prefixes but no handlers. The only
implemented route is `GET /api/v1/health`.

`dto/`, `domain/`, and `ports/` are optional extension points. The primary partition
is controller/service/repository. Database access is implemented directly in the
repository; there is no separate persistence folder. Do not create extra layers
until an implemented operation needs them.

## Ownership

- Properties owns inventory, advertised details, and verification.
- Rentals owns availability, allocations, agreements, and actual stays.
- Discovery combines Properties and Rentals for date-aware search.
- Reviews owns submission/publication rules and obtains stay facts from Rentals.
- Staff/admin endpoints belong to their relevant business feature.
- Communication and notifications are deferred. Maintenance/commercial features are later scope.

Properties must not depend on Rentals for search. Inventory edits affecting active
commitments need an explicit orchestration workflow; never silently reduce
reserved capacity. Design that workflow before implementing such edits.

## Transactions

Confirmation, cancellation, and extension paths must share an explicit PostgreSQL
transaction/locking strategy. Implement it with the chosen adapter; no no-op
transaction runner is provided.

## Verification

Unit tests live alongside behavior. Architecture tests check source dependencies;
HTTP tests boot the application. Add real-PostgreSQL tests under `test/integration/`
when persistence exists. Current tests do not establish booking correctness.

## Official references

- [Nest modules](https://docs.nestjs.com/modules)
- [Nest providers](https://docs.nestjs.com/providers)
- [Custom providers](https://docs.nestjs.com/fundamentals/custom-providers)
- [Nest testing](https://docs.nestjs.com/fundamentals/testing)
