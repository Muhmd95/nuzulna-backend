# Operations Module

The Operations module coordinates staff work dispatch, task queues, and staff working hours/availability.

## Boundaries & Principles

- **Lean & Cycle-Free**: Depends only on `Identity` for staff/moderator lookup.
- **Polymorphic Tasks**: Uses `task_type` (`verification`, `viewing`, `application`, `extension`, `maintenance`) and generic reference IDs to decouple from specific domain entities.
- **External Integration**: Other modules inject `OperationsFacade` to create staff assignments without Operations having compile-time dependencies on those callers.
