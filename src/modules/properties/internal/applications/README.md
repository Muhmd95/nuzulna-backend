# Property Applications

Property-scoped rental and extension application intake. Landlord view of applications for their properties.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `property-applications.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `property-applications.service.ts`: business operations and coordination.
- `property-applications.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `property-applications.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
