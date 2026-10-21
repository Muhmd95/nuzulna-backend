# AccommodationSearch

Compose published property results with rental availability through public module interfaces. Properties must not import Rentals for search.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `accommodation-search.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `accommodation-search.service.ts`: business operations and coordination.
- `accommodation-search.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `accommodation-search.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
