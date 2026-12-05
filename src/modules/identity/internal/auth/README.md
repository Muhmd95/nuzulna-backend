# Auth

Authentication, credentials, OAuth, sessions, verification tokens, and authorization guards/RBAC.

Owns:
- `user_credentials`
- `oauth_accounts`
- `user_sessions`
- `verification_tokens`

Structure:

`Controller -> Service -> Repository`

- `auth.controller.ts` (`AuthenticationController`): HTTP handlers under `/auth` (register, register/landlord, verify-email, login, refresh, logout, resend-otp, forgot-password, reset-password) and `/me/sessions` (list active sessions, revoke one session, revoke all sessions).
- `auth.service.ts` (`AuthenticationService`): Password hashing, OTP/reset flows, JWT & session issuance/management, and credential verification.
- `auth.repository.ts` (`AuthenticationRepository`): PostgreSQL persistence via `PrismaService` and constraint error mapping.
- `auth.module.ts` (`AuthenticationModule`): Registers controller, service, repository, `JwtAuthGuard`, JWT config, and verification email port; exports `AuthenticationService`, `JwtAuthGuard`, and `JwtModule`.
- `jwt-auth.guard.ts` (`JwtAuthGuard`): Global Bearer JWT authentication guard (registered via `APP_GUARD` in `IdentityModule`) that skips `@Public()` routes and attaches `AuthenticatedUser` onto `request.user`.
- Future authorization guards (`RolesGuard`, ownership/status checks) live here.
