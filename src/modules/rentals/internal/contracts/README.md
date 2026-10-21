# Contracts

Agreed terms, required acceptances, confirmation, cancellation, and historical snapshots.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `contracts.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `contracts.service.ts`: business operations and coordination.
- `contracts.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `contracts.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
