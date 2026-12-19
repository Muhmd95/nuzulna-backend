import { Inject, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Logger } from 'nestjs-pino';
import type {
  NotificationEventName,
  NotificationEventPayloads,
} from './notification-events.types.js';

/**
 * Fault-isolated publisher for decoupled notification domain events.
 * Awaits listener completion so serverless functions and tests never leave
 * floating promises, while catching and logging listener failures so business
 * mutations never fail because of notification delivery.
 */
@Injectable()
export class NotificationEventPublisher {
  constructor(
    @Inject(EventEmitter2)
    private readonly eventEmitter: EventEmitter2,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async publish<K extends NotificationEventName>(
    event: K,
    payload: NotificationEventPayloads[K],
  ): Promise<void> {
    try {
      await this.eventEmitter.emitAsync(event, payload);
    } catch (error: unknown) {
      this.logger.error(
        { err: error, event },
        'Failed to handle notification domain event',
      );
    }
  }
}
