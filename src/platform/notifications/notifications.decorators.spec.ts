import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { DomainError } from '../../shared/errors/index.js';
import {
  extractNotificationActor,
  type NotificationActorUser,
} from './notifications.decorators.js';

function createContext(user?: NotificationActorUser): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => (user ? { user } : {}),
    }),
  } as unknown as ExecutionContext;
}

describe('extractNotificationActor', () => {
  it('returns the authenticated user attached to request.user', () => {
    const actor: NotificationActorUser = {
      userId: '42',
      sessionId: 'sess-1',
      roleType: 'standard',
      roles: ['standard'],
    };

    expect(extractNotificationActor(undefined, createContext(actor))).toBe(
      actor,
    );
  });

  it('throws DomainError.unauthorized when request.user is missing', () => {
    expect(() =>
      extractNotificationActor(undefined, createContext(undefined)),
    ).toThrow(DomainError);

    try {
      extractNotificationActor(undefined, createContext(undefined));
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).category).toBe('UNAUTHORIZED');
      expect((error as DomainError).code).toBe('MISSING_ACCESS_TOKEN');
    }
  });
});
