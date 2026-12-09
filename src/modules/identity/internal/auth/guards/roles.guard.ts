import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DomainError } from '../../../../../shared/errors/index.js';
import { IS_PUBLIC_KEY, ROLES_KEY } from '../../../public/auth.decorators.js';
import type {
  AuthenticatedRequest,
  AuthUserRole,
} from '../../../public/auth.types.js';

/**
 * Global NestJS authorization guard enforcing `@Roles(...)` metadata against `request.user`.
 * Runs after `JwtAuthGuard`; routes without `@Roles(...)` metadata are permitted for any authenticated caller.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    @Inject(Reflector)
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      return true;
    }

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requiredRoles = this.reflector.getAllAndOverride<
      readonly AuthUserRole[] | undefined
    >(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) {
      throw DomainError.unauthorized(
        'MISSING_ACCESS_TOKEN',
        'Authentication token is required.',
      );
    }

    const hasRole = requiredRoles.some(
      (role) => user.roleType === role || user.roles.includes(role),
    );
    if (!hasRole) {
      throw DomainError.forbidden(
        'INSUFFICIENT_ROLE',
        'You do not have permission to perform this action.',
      );
    }

    return true;
  }
}
