import { Inject, Injectable } from '@nestjs/common';
import { NotificationsRepository } from './notifications.repository.js';

/** In-app notifications persistence and read-receipt management. Decoupled from business domains. */
@Injectable()
export class NotificationsService {
  constructor(
    @Inject(NotificationsRepository)
    private readonly repository: NotificationsRepository,
  ) {}
}
