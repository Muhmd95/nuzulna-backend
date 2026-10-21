# Extensions

Extension requests and atomic agreement/reservation amendments. Implement after the core confirmation journey.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `extensions.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `extensions.service.ts`: business operations and coordination.
- `extensions.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `extensions.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
