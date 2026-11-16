# Communication Module

The Communication module manages context-bound conversation threads and sequential messaging.

## Boundaries & Principles

- **Hard Rule**: Customer and Landlord **never share a thread**. All threads are staff-mediated (`customer_staff` or `landlord_staff`).
- **Dependencies**: Depends on `Identity` (participant verification) and `Operations` (staff task association).
- **Polymorphic Context**: Binds to `listing`, `viewing`, `application`, `contract`, `proposal`, or `maintenance` contexts without requiring compile-time dependencies on those domain models.
