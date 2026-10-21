# Access

Role, ownership, and assignment checks. Feature owners must enforce their own resource-specific permissions.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `access.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `access.service.ts`: business operations and coordination.
- `access.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `access.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
