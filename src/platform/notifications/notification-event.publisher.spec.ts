import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { Logger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { NOTIFICATION_EVENTS } from './notification-events.types.js';
import { NotificationEventPublisher } from './notification-event.publisher.js';

describe('NotificationEventPublisher', () => {
  it('awaits emitAsync with the event name and payload', async () => {
    const emitAsync = vi.fn().mockResolvedValue([]);
    const error = vi.fn();
    const logger = { error } as unknown as Logger;
    const publisher = new NotificationEventPublisher(
      { emitAsync } as unknown as EventEmitter2,
      logger,
    );

    const payload = {
      applicationId: '1',
      landlordId: '2',
      listingTitle: 'Sunny Flat',
    };
    await publisher.publish(NOTIFICATION_EVENTS.APPLICATION_SUBMITTED, payload);

    expect(emitAsync).toHaveBeenCalledWith(
      NOTIFICATION_EVENTS.APPLICATION_SUBMITTED,
      payload,
    );
    expect(error).not.toHaveBeenCalled();
  });

  it('catches and logs listener failures without rethrowing', async () => {
    const err = new Error('DB blip');
    const emitAsync = vi.fn().mockRejectedValue(err);
    const error = vi.fn();
    const logger = { error } as unknown as Logger;
    const publisher = new NotificationEventPublisher(
      { emitAsync } as unknown as EventEmitter2,
      logger,
    );

    await expect(
      publisher.publish(NOTIFICATION_EVENTS.PROPOSAL_CREATED, {
        proposalId: '10',
        postId: '3',
        postAuthorUserId: '5',
      }),
    ).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledWith(
      { err, event: NOTIFICATION_EVENTS.PROPOSAL_CREATED },
      'Failed to handle notification domain event',
    );
  });
});
