# PropertyReviews

Property review eligibility, submission, duplicate limits, and publication. Obtain authoritative stay facts from Rentals.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `property-reviews.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `property-reviews.service.ts`: business operations and coordination.
- `property-reviews.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `property-reviews.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
