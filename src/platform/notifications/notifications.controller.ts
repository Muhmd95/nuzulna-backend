import { Controller, Inject } from '@nestjs/common';
import { NotificationsService } from './notifications.service.js';

/** In-app notifications endpoints: GET /api/v1/notifications, PATCH /api/v1/notifications/:id/read. */
@Controller('notifications')
export class NotificationsController {
  constructor(
    @Inject(NotificationsService)
    private readonly service: NotificationsService,
  ) {}
}
