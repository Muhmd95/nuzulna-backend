# Matching

User and student matching for accommodation discovery.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `matching.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `matching.service.ts`: business operations and coordination.
- `matching.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `matching.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
