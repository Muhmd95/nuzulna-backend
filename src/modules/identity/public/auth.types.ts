import type { Request } from 'express';

/**
 * Role names embedded in JWT access tokens.
 * Mirrors the database `user_role_type` enum without exposing `internal/` files across modules.
 */
export type AuthUserRole =
  'standard' | 'student' | 'landlord' | 'staff' | 'moderator' | 'admin';

/**
 * Authenticated caller identity extracted from a verified Bearer JWT by `JwtAuthGuard`
 * and exposed to controllers through `@CurrentUser()`.
 */
export interface AuthenticatedUser {
  readonly userId: string;
  readonly sessionId: string;
  readonly roleType: AuthUserRole;
  readonly roles: readonly AuthUserRole[];
}

/**
 * Express request augmented with `user` after `JwtAuthGuard` validates the access token.
 */
export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}
