# ViewingRequests

Viewing request lifecycle and assigned staff. Viewings do not reserve rental capacity.

The controller, service, and repository are registered and wired:

`Controller -> Service -> Repository`

- `viewing-requests.controller.ts`: HTTP input/output. No business routes are exposed yet.
- `viewing-requests.service.ts`: business operations and coordination.
- `viewing-requests.repository.ts`: PostgreSQL access once the ORM/driver is chosen. Currently no persistence methods or connection.
- `viewing-requests.module.ts`: registers the three classes; exports only the internal service.

Database access belongs directly in the repository. DTO/domain/ports directories are optional extension points, not required layers.
The main organization is the three files above. Add tests alongside implemented behavior.
