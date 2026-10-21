# Inventory

Apartment, room, and shared-place structure. Capacity edits must be checked against existing rental commitments through an agreed workflow.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `inventory.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `inventory.service.ts`: business operations and coordination.
- `inventory.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `inventory.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
