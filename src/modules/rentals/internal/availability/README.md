# Availability

Authoritative reservations, rental blocks, overlap checks, and calendar queries. All allocation-changing paths must share the locking strategy.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `availability.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `availability.service.ts`: business operations and coordination.
- `availability.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `availability.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
