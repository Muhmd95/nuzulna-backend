# Accounts

Account identity and lifecycle. Implement persistence and permissions before exposing account operations.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `accounts.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `accounts.service.ts`: business operations and coordination.
- `accounts.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `accounts.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
