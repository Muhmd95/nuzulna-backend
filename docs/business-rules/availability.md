# Availability — implementation requirements

Confirmed whole-apartment allocations must not conflict with room/place allocations.
Shared rooms cannot exceed capacity. Every allocation write must use the same
transaction/locking strategy, including extensions.

Decide interval boundaries, turnaround gaps, place identity versus capacity,
blocking statuses, inventory edits, and cancellations. The delivery plan proposes
half-open `[start, end)` intervals; this is not an implemented policy.

Test simultaneous requests for the final place using real PostgreSQL. Calendars
and date-aware search read authoritative availability. A viewing does not reserve
capacity. No reservation operations are exposed in this scaffold.
