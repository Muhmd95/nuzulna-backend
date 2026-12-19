import {
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { DomainError } from '../../shared/errors/index.js';

/**
 * Local view of the authenticated user placed on `request.user` by the global `JwtAuthGuard`.
 * Kept inside `src/platform/notifications/` so platform code never imports from `src/modules/`.
 */
export interface NotificationActorUser {
  readonly userId: string;
  readonly sessionId: string;
  readonly roleType: string;
  readonly roles: readonly string[];
}

export interface NotificationAuthenticatedRequest extends Request {
  user?: NotificationActorUser;
}

/**
 * Extracts `request.user` and fails closed with `401` if absent.
 */
export function extractNotificationActor(
  _data: unknown,
  context: ExecutionContext,
): NotificationActorUser {
  const request = context
    .switchToHttp()
    .getRequest<NotificationAuthenticatedRequest>();
  if (!request.user) {
    throw DomainError.unauthorized(
      'MISSING_ACCESS_TOKEN',
      'Authentication token is required.',
    );
  }
  return request.user;
}

/** Parameter decorator exposing the authenticated caller inside `NotificationsController`. */
export const NotificationActor = createParamDecorator(extractNotificationActor);
