# Rental lifecycle — rules to adopt

Applications request accommodation. Contracts preserve agreed terms. Reservations
allocate confirmed capacity. Actual stays record who lived there and when.

Decide required acceptances, confirmation authority, cancellations, move-in/out,
early departure, overdue occupancy, amendments, and allowed transitions. Preserve
agreement history when advertised terms change.

Confirmation must update contracts and allocations atomically. Extensions reuse
the conflict/locking strategy. Pending applications and viewings do not reserve
capacity. No lifecycle operation is implemented yet.
