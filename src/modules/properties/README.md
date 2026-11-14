# Properties

Other business modules may import `PropertiesModule`, inject its exported `PropertiesFacade`, and use contracts in `public/`.

Internal features:
- `inventory/`: Apartment, room, and shared-place structure. Capacity edits must be checked against existing rental commitments through an agreed workflow.
- `listings/`: Listing descriptions, advertised terms, and publication state. A published listing is not proof of date availability.
- `verification/`: Staff inspection findings and prerequisites for listing publication.
- `applications/`: Property-scoped rental and extension application intake. Landlord view of applications for their properties.

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
