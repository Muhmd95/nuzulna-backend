# PeopleReviews

People review eligibility based on actual shared occupancy, self-review checks, and duplicate limits.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `people-reviews.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `people-reviews.service.ts`: business operations and coordination.
- `people-reviews.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `people-reviews.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
