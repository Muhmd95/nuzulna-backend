# Identity

Other business modules may import `IdentityModule`, inject its exported `IdentityFacade`, and use contracts in `public/`.

Internal features:
- `accounts/`: Account identity and lifecycle. Implement persistence and permissions before exposing account operations.
- `authentication/`: Authentication strategy is undecided. No login, password, token, or session implementation is included.
- `profiles/`: Public/private profile fields and student information. Adopt profile visibility rules first.
- `access/`: Role, ownership, and assignment checks. Feature owners must enforce their own resource-specific permissions.

Only module/service wiring is implemented. Do not add fake success responses or in-memory substitutes for PostgreSQL-backed business operations.
