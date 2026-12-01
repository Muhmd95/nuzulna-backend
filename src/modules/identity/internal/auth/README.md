# Auth

Authentication, credentials, OAuth, sessions, verification tokens, and authorization guards/RBAC.

Owns:
- `user_credentials`
- `oauth_accounts`
- `user_sessions`
- `verification_tokens`

Structure:

`Controller -> Service -> Repository`

- `auth.controller.ts` (`AuthenticationController`): HTTP handlers under `/auth` (register, register/landlord, verify-email, login, refresh, logout, resend-otp, forgot-password, reset-password).
- `auth.service.ts` (`AuthenticationService`): Password hashing, OTP/reset flows, JWT & session issuance, and credential verification.
- `auth.repository.ts` (`AuthenticationRepository`): PostgreSQL persistence via `PrismaService` and constraint error mapping.
- `auth.module.ts` (`AuthenticationModule`): Registers controller, service, repository, JWT config, and verification email port; exports `AuthenticationService`.
- Future authorization guards (`JwtAuthGuard`, `RolesGuard`, ownership/status checks) live here.
