import { Inject, Injectable } from '@nestjs/common';
import { MessagesRepository } from './messages.repository.js';

/** Manages sequential MESSAGES tagged with sender (USER or STAFF) within a thread. */
@Injectable()
export class MessagesService {
  constructor(
    @Inject(MessagesRepository)
    private readonly repository: MessagesRepository,
  ) {}
}
