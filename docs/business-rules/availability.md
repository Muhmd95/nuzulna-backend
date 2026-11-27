# Availability — implementation requirements

Confirmed whole-apartment (`rental_mode = 'whole'`) contracts must not conflict
with private-room (`rental_mode = 'rooms'`) contracts on the same apartment.
`rooms.capacity` is pinned to `1` in the database (private bedrooms only; shared
rooms are out of scope).

There is no separate `calendar_entries` table; availability and overlap checks are
computed directly by querying `contracts` (`planned_start`, `planned_end`,
`status`) joined through `rental_applications` and `listings`. Every
contract-creating or extension write must use the same PostgreSQL
transaction/locking strategy.

Decide interval boundaries (for example half-open `[start, end)`), turnaround
gaps, blocking contract statuses, inventory edits, and cancellations.

Test simultaneous requests for the final available unit/room using real
PostgreSQL. Availability checks and date-aware search read authoritative
`contracts` state. A viewing request or pending application does not reserve
capacity. No reservation operations are exposed in this scaffold yet.
