# Profiles

Public/private profile fields and student information. Adopt profile visibility rules first.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `profiles.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `profiles.service.ts`: business operations and coordination.
- `profiles.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `profiles.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
