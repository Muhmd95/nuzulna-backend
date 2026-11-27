# ADR 0001: Business modules with internal controller/service/repository features

- Status: Accepted for the initial scaffold
- Date: 21 October 2026
- Updated: 22 October 2026 — removed redundant persistence placeholder folders.
- Updated: 27 November 2026 — selected `pg` raw SQL with Prisma as SQL migration runner (`0001`–`0010`); `Operations` and `Viewings`/`Reviews`/`Properties`/`Rentals`/`Identity` hold the active PostgreSQL schema, while `Communication` and `Maintenance` scaffolds remain empty/deferred and `calendar_entries`/`stays`/`students` were removed from scope.

## Context

Nuzulna is a learning project with two backend and two frontend developers. The
team selected TypeScript, NestJS, and PostgreSQL (`pg`) with Prisma as the SQL
migration runner. Rental correctness requires coordinated contracts and overlap
queries across apartments and private rooms.

## Decision

Build one Nest application with the business modules (`Identity`, `Operations`,
`Properties`, `Rentals`, `Viewings`, `Discovery`, `Reviews`, and empty deferred
scaffolds for `Communication` and `Maintenance`). Organize each into internal
features with controller, service, repository, and module files. Export a facade
where other business modules need an entry point. Add abstract API contracts
only when their indirection is useful. Repositories contain database-access
implementations directly; separate persistence folders are omitted.

Keep applications, contracts, availability, stays queries, and extensions within
Rentals. Discovery composes property information and rental availability. Defer
Communication, Maintenance, and notifications table persistence from the initial
database migrations.

## Consequences

One startup and release unit. Module boundaries need review and automated checks.
Persistence and transaction implementation follow database-tool selection. Empty
scaffold classes are not completed business features.

Keep Vitest and Oxlint from the current official Nest starter, strict TypeScript,
and a reproducible npm lockfile. Record future tooling changes with evidence.
