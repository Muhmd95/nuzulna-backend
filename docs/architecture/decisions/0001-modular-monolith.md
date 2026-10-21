# ADR 0001: Business modules with internal controller/service/repository features

- Status: Accepted for the initial scaffold
- Date: 21 October 2026
- Updated: 22 October 2026 — removed redundant persistence placeholder folders.

## Context

Nuzulna is a learning project with two backend and two frontend developers. The
team selected TypeScript, NestJS, and PostgreSQL and deferred its ORM decision.
Rental correctness requires coordinated contracts, allocations, and actual stays.

## Decision

Build one Nest application with Identity, Properties, Discovery, Viewings, Rentals,
and Reviews. Organize each into internal features with controller, service,
repository, and module files. Export a facade where other business modules need an
entry point. Add abstract API contracts only when their indirection is useful.
Repositories contain database-access implementations directly; separate persistence
folders are omitted.

Keep applications, contracts, availability, stays, and extensions within Rentals.
Discovery composes property information and rental availability. Defer
Communication and notifications from initial scope while retaining their submitted
proposal requirements in the backlog.

## Consequences

One startup and release unit. Module boundaries need review and automated checks.
Persistence and transaction implementation follow database-tool selection. Empty
scaffold classes are not completed business features.

Keep Vitest and Oxlint from the current official Nest starter, strict TypeScript,
and a reproducible npm lockfile. Record future tooling changes with evidence.
