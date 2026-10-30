# ERD — partial draft

User entity is settled (see `docs/database/data-dictionary.md` and
`docs/database/ddl/0001-user-entity.sql`). The remaining entities follow as
their rounds close.

## Settled fragment: User entity (Identity module)

Entities: `users`, `profiles`, `students`, `universities`.

```text
users 1─0..1 profiles   (PF=user_id; profile is owned — cascade-deletes with its user)
users 1─0..1 students   (FK=user_id; owned — cascade-deletes with its user)
students *─1 universities (FK=university_id, NOT NULL)
users 1─* students (verified_by admin-override self-FK; ON DELETE SET NULL — attribution optional)
```

Delete policy settled with the user entity:

- owned rows cascade (profiles, students die with their owner);
- future people-reviews: `reviewer_user_id` cascades (B2, author leaves);
  `target_user_id` `SET NULL` (B3/U-GHOST — surviving reviews display
  "User deleted");
- hard delete only; `status` is `active`/`suspended`, no soft-delete state.

## Pending (next rounds, in order)

1. Properties: apartments/rooms/shared places, `ownership_id` question, listings,
   verification records.
2. Rentals: applications, contracts (+snapshots), allocations/reservations,
   stays, extensions — the temporal core.
3. Viewings: requests, appointments, staff availability.
4. Reviews: eligibility machinery counts on the stays.
5. Discovery reference data (universities usage, campus, D13 proximity).
