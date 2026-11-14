# Roles

Disjoint role management: user, student, admin, staff, landlord. All roles are subrelations of the main user relation.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `roles.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `roles.service.ts`: business operations and coordination.
- `roles.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `roles.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
