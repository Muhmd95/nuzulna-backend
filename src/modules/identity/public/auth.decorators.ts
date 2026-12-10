import {
  createParamDecorator,
  type CustomDecorator,
  type ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { DomainError } from '../../../shared/errors/index.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
  AuthUserRole,
} from './auth.types.js';

/**
 * Metadata key set by `@Public()` at application startup and read by `JwtAuthGuard`
 * via NestJS `Reflector` to bypass Bearer access token verification on open routes.
 */
export const IS_PUBLIC_KEY = 'auth:is_public';

/**
 * Metadata key set by `@Roles(...)` and read by `RolesGuard` via NestJS `Reflector`
 * to enforce role-based access control on protected routes.
 */
export const ROLES_KEY = 'auth:roles';

/**
 * Marks a controller class or route handler as publicly accessible without an access token.
 * Attaches `IS_PUBLIC_KEY = true` metadata so the global `JwtAuthGuard` skips token checks.
 */
export const Public = (): CustomDecorator<string> =>
  SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Restricts a controller class or route handler to callers holding one of the specified roles.
 * Method-level `@Roles(...)` overrides class-level `@Roles(...)`.
 */
export const Roles = (
  ...roles: readonly AuthUserRole[]
): CustomDecorator<string> => SetMetadata(ROLES_KEY, roles);

/**
 * Extracts the authenticated user attached to `request.user` by `JwtAuthGuard`.
 * Fails closed with `401` if a protected handler reads `@CurrentUser()` without an active user.
 */
export function extractCurrentUser(
  _data: unknown,
  context: ExecutionContext,
): AuthenticatedUser {
  const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!request.user) {
    throw DomainError.unauthorized(
      'MISSING_ACCESS_TOKEN',
      'Authentication token is required.',
    );
  }
  return request.user;
}

/**
 * Parameter decorator that injects the verified `AuthenticatedUser` from `request.user`
 * directly into a controller method parameter (for example: `@CurrentUser() user: AuthenticatedUser`).
 */
export const CurrentUser = createParamDecorator(extractCurrentUser);
