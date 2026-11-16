# Conversations Feature

Sub-module of Communication managing context-bound `CONVERSATION` threads.

## Hard Business Rule

- **Channel segregation**: `channel_type` is strictly either `customer_staff` or `landlord_staff`.
- **Customer and landlord NEVER share a thread**. All communications are staff-mediated.
- **Context polymorphism**: Supports `listing`, `viewing`, `application`, `contract`, `proposal`, `maintenance`.
