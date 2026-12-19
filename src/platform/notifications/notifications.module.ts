import { Global, Module } from '@nestjs/common';
import { NotificationEventPublisher } from './notification-event.publisher.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsListener } from './notifications.listener.js';
import { NotificationsRealtimeService } from './notifications-realtime.service.js';
import { NotificationsRepository } from './notifications.repository.js';
import { NotificationsService } from './notifications.service.js';

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsRepository,
    NotificationsRealtimeService,
    NotificationsService,
    NotificationEventPublisher,
    NotificationsListener,
  ],
  exports: [
    NotificationEventPublisher,
    NotificationsService,
    NotificationsRealtimeService,
  ],
})
export class NotificationsModule {}
