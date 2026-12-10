import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import { IS_PUBLIC_KEY, ROLES_KEY } from '../../../public/auth.decorators.js';
import type {
  AuthenticatedRequest,
  AuthUserRole,
} from '../../../public/auth.types.js';
import {
  AccountStatus,
  StaffStatus,
  UserRoleType,
} from '../domain/identity.enums.js';

type CriticalRole =
  | typeof UserRoleType.ADMIN
  | typeof UserRoleType.MODERATOR
  | typeof UserRoleType.STAFF;

function isCriticalRole(role: AuthUserRole): role is CriticalRole {
  return (
    role === UserRoleType.ADMIN ||
    role === UserRoleType.MODERATOR ||
    role === UserRoleType.STAFF
  );
}

/**
 * Global NestJS authorization guard enforcing `@Roles(...)` metadata against `request.user`.
 * Runs after `JwtAuthGuard`. First checks the JWT role statelessly, then verifies critical
 * roles (`admin`, `moderator`, `staff`) live against PostgreSQL (account status + matched subtype row only).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    @Inject(Reflector)
    private readonly reflector: Reflector,
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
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

    const matchedRole = requiredRoles.find(
      (role) => user.roleType === role || user.roles.includes(role),
    );
    if (!matchedRole) {
      throw DomainError.forbidden(
        'INSUFFICIENT_ROLE',
        'You do not have permission to perform this action.',
      );
    }

    if (!isCriticalRole(matchedRole)) {
      return true;
    }

    await this.verifyCriticalRoleInDatabase(user.userId, matchedRole);
    return true;
  }

  private async verifyCriticalRoleInDatabase(
    rawUserId: string,
    role: CriticalRole,
  ): Promise<void> {
    if (!/^[1-9]\d*$/.test(rawUserId)) {
      throw DomainError.unauthorized(
        'INVALID_OR_EXPIRED_ACCESS_TOKEN',
        'Access token is invalid or has expired.',
      );
    }

    const userId = BigInt(rawUserId);

    if (role === UserRoleType.ADMIN) {
      const record = await this.prisma.users.findUnique({
        where: { user_id: userId },
        select: {
          role_type: true,
          account_status: true,
          admins: { select: { admin_id: true } },
        },
      });
      assertActiveCriticalRecord(record, UserRoleType.ADMIN);
      if (!record.admins) {
        throw forbiddenRole();
      }
      return;
    }

    if (role === UserRoleType.MODERATOR) {
      const record = await this.prisma.users.findUnique({
        where: { user_id: userId },
        select: {
          role_type: true,
          account_status: true,
          moderators: { select: { moderator_id: true } },
        },
      });
      assertActiveCriticalRecord(record, UserRoleType.MODERATOR);
      if (!record.moderators) {
        throw forbiddenRole();
      }
      return;
    }

    const record = await this.prisma.users.findUnique({
      where: { user_id: userId },
      select: {
        role_type: true,
        account_status: true,
        staff: { select: { staff_id: true, status: true } },
      },
    });
    assertActiveCriticalRecord(record, UserRoleType.STAFF);
    if (!record.staff || record.staff.status !== StaffStatus.ACTIVE) {
      throw forbiddenRole();
    }
  }
}

function assertActiveCriticalRecord(
  record: {
    readonly role_type: AuthUserRole;
    readonly account_status: AccountStatus;
  } | null,
  expectedRole: CriticalRole,
): asserts record is {
  readonly role_type: CriticalRole;
  readonly account_status: typeof AccountStatus.ACTIVE;
} {
  if (!record) {
    throw forbiddenRole();
  }
  if (record.account_status !== AccountStatus.ACTIVE) {
    throw DomainError.forbidden(
      'ACCOUNT_UNAVAILABLE',
      'This account is not active.',
    );
  }
  if (record.role_type !== expectedRole) {
    throw forbiddenRole();
  }
}

function forbiddenRole(): DomainError {
  return DomainError.forbidden(
    'INSUFFICIENT_ROLE',
    'You do not have permission to perform this action.',
  );
}
