# Users

End-user account lifecycle, profile management, housemate discovery, and landlord self-service.

Owns:
- `users` (base account lifecycle: `pending_verification` -> `incomplete_profile` -> `active` requiring `national_id`, plus `suspended` / `deactivated`)
- `profiles` (public/private fields, JSONB `preferences` with GIN index, cached `rating_value`)
- `profile_languages` (normalized spoken languages)
- `landlords` (landlord self-promotion and business profile)

Structure:

`Controller -> Service -> Repository`

- `users.controller.ts`: HTTP input/output (`/me`, `/users/*`, `/users/:id/landlord`). No business routes exposed yet.
- `users.service.ts`: Account/profile/landlord workflows and permissions.
- `users.repository.ts`: PostgreSQL access via `PrismaService`.
- `users.module.ts`: Registers the three classes; exports `UsersService` for `IdentityFacade` and sibling `AdminModule`.
- When adding endpoints, group DTOs under `dto/users.dto.ts` (or `dto/<resource>.dto.ts`) and keep repo/service interfaces in `users.types.ts`.
