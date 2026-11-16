# Maintenance Requests Feature

Sub-module of Maintenance managing tenant `MAINTENANCE_REQUEST` records.

## Responsibilities

- Tenant files maintenance requests under an active `RENTAL_CONTRACT` (verified via `RentalsFacade`).
- Staff reviews and forwards tasks to `Operations` (`task_type: 'maintenance'`).
- Updates maintenance resolution status: `submitted` -> `forwarded` -> `completed`.
