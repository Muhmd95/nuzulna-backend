import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { DomainError } from '../../../shared/errors/index.js';
import {
  extractCurrentUser,
  IS_PUBLIC_KEY,
  Public,
  Roles,
  ROLES_KEY,
} from './auth.decorators.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
  AuthUserRole,
} from './auth.types.js';

function createHttpContext(user?: AuthenticatedUser): ExecutionContext {
  const request = (user ? { user } : {}) as unknown as AuthenticatedRequest;
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('Auth public decorators', () => {
  it('attaches IS_PUBLIC_KEY metadata on methods and classes via @Public()', () => {
    class OpenController {
      @Public()
      openMethod(this: void): void {}
    }

    @Public()
    class PublicController {
      inheritedMethod(this: void): void {}
    }

    const reflector = new Reflector();
    expect(
      reflector.get<boolean>(
        IS_PUBLIC_KEY,
        OpenController.prototype.openMethod,
      ),
    ).toBe(true);
    expect(reflector.get<boolean>(IS_PUBLIC_KEY, PublicController)).toBe(true);
    expect(
      reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
        PublicController.prototype.inheritedMethod,
        PublicController,
      ]),
    ).toBe(true);
  });

  it('attaches ROLES_KEY metadata on classes and methods via @Roles()', () => {
    @Roles('admin')
    class AdminOnlyController {
      adminMethod(this: void): void {}

      @Roles('admin', 'moderator')
      sharedMethod(this: void): void {}
    }

    const reflector = new Reflector();
    expect(
      reflector.get<AuthUserRole[]>(ROLES_KEY, AdminOnlyController),
    ).toEqual(['admin']);
    expect(
      reflector.getAllAndOverride<AuthUserRole[]>(ROLES_KEY, [
        AdminOnlyController.prototype.adminMethod,
        AdminOnlyController,
      ]),
    ).toEqual(['admin']);
    expect(
      reflector.getAllAndOverride<AuthUserRole[]>(ROLES_KEY, [
        AdminOnlyController.prototype.sharedMethod,
        AdminOnlyController,
      ]),
    ).toEqual(['admin', 'moderator']);
  });

  it('extracts AuthenticatedUser from request.user via extractCurrentUser', () => {
    const expectedUser: AuthenticatedUser = {
      userId: '42',
      sessionId: '11111111-1111-4111-8111-111111111111',
      roleType: 'landlord',
      roles: ['landlord'],
    };

    expect(
      extractCurrentUser(undefined, createHttpContext(expectedUser)),
    ).toEqual(expectedUser);
  });

  it('throws DomainError.unauthorized when request.user is missing', () => {
    expect(() =>
      extractCurrentUser(undefined, createHttpContext()),
    ).toThrowError(DomainError);

    try {
      extractCurrentUser(undefined, createHttpContext());
    } catch (error: unknown) {
      expect(error).toMatchObject({
        code: 'MISSING_ACCESS_TOKEN',
        category: 'UNAUTHORIZED',
      });
    }
  });
});
