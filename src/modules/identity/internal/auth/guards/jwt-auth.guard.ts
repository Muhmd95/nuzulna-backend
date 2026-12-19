import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { z } from 'zod';
import { DomainError } from '../../../../../shared/errors/index.js';
import { IS_PUBLIC_KEY } from '../../../public/auth.decorators.js';
import type { AuthenticatedRequest } from '../../../public/auth.types.js';
import { UserRoleType } from '../domain/identity.enums.js';

const PositiveNumericIdSchema = z.string().regex(/^[1-9]\d*$/);

const JwtAccessClaimsSchema = z
  .object({
    sub: PositiveNumericIdSchema,
    user_id: PositiveNumericIdSchema,
    session_id: z.string().uuid(),
    roles: z.array(z.enum(UserRoleType)).min(1),
    auth_time: z.number().int().positive().optional(),
  })
  .refine((claims) => claims.sub === claims.user_id, {
    message: 'Token subject must match user_id',
  });

type ValidatedAccessClaims = z.infer<typeof JwtAccessClaimsSchema>;

/**
 * Global NestJS authentication guard that validates Bearer JWT access tokens statelessly.
 * Skips routes marked with `@Public()`, verifies token signature and expiry via `JwtService`,
 * and attaches the parsed `AuthenticatedUser` onto `request.user` for `@CurrentUser()`.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector)
    private readonly reflector: Reflector,
    @Inject(JwtService)
    private readonly jwtService: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }

    // Read `@Public()` metadata on the route handler first, then fall back to the controller class.
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);
    const claims = await this.verifyAccessToken(token);

    const primaryRole = claims.roles[0];
    if (!primaryRole) {
      throw DomainError.unauthorized(
        'INVALID_OR_EXPIRED_ACCESS_TOKEN',
        'Access token is invalid or has expired.',
      );
    }

    request.user = {
      userId: claims.user_id,
      sessionId: claims.session_id,
      roleType: primaryRole,
      roles: claims.roles,
      ...(claims.auth_time !== undefined ? { authTime: claims.auth_time } : {}),
    };

    return true;
  }

  private async verifyAccessToken(
    token: string,
  ): Promise<ValidatedAccessClaims> {
    let payload: unknown;
    try {
      payload =
        await this.jwtService.verifyAsync<Record<string, unknown>>(token);
    } catch {
      throw DomainError.unauthorized(
        'INVALID_OR_EXPIRED_ACCESS_TOKEN',
        'Access token is invalid or has expired.',
      );
    }

    const parsed = JwtAccessClaimsSchema.safeParse(payload);
    if (!parsed.success) {
      throw DomainError.unauthorized(
        'INVALID_OR_EXPIRED_ACCESS_TOKEN',
        'Access token is invalid or has expired.',
      );
    }

    return parsed.data;
  }
}

/**
 * Extracts the raw JWT from an `Authorization: Bearer <token>` header.
 * Distinguishes a missing header (`MISSING_ACCESS_TOKEN`) from a malformed scheme (`INVALID_ACCESS_TOKEN`).
 */
function extractBearerToken(authorizationHeader: string | undefined): string {
  const trimmed = authorizationHeader?.trim();
  if (!trimmed) {
    throw DomainError.unauthorized(
      'MISSING_ACCESS_TOKEN',
      'Authentication token is required.',
    );
  }

  const match = /^Bearer\s+(\S+)$/i.exec(trimmed);
  const token = match?.[1];
  if (!token) {
    throw DomainError.unauthorized(
      'INVALID_ACCESS_TOKEN',
      'Authorization header must use the Bearer scheme.',
    );
  }

  return token;
}
