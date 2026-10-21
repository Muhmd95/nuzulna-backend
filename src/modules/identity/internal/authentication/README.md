# Authentication

Authentication strategy is undecided. No login, password, token, or session implementation is included.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `authentication.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `authentication.service.ts`: business operations and coordination.
- `authentication.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `authentication.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
