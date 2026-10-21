# RentalApplications

Rental applications and permitted transitions. A pending application does not reserve accommodation.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `rental-applications.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `rental-applications.service.ts`: business operations and coordination.
- `rental-applications.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `rental-applications.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
