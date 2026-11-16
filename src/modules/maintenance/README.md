# Maintenance Module (Deferred to Final Stage)

The Maintenance module manages tenant maintenance requests for active leases.

## Boundaries & Principles

- **Dependencies**: Depends on `Rentals` (verifying active contract occupancy), `Operations` (dispatching repair tasks), and `Identity` (tenant and staff verification).
- **Workflow**: `submitted` -> `forwarded` (assigned in Operations) -> `completed`.
