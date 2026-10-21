# Stays

Actual occupants and recorded move-in/out dates, kept separate from planned contract dates. Provide occupancy facts to Reviews.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `stays.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `stays.service.ts`: business operations and coordination.
- `stays.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `stays.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
