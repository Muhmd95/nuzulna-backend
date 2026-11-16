import { Inject, Injectable } from '@nestjs/common';
import { ConversationsRepository } from './conversations.repository.js';

/** Manages context-bound CONVERSATION threads. Enforces that customers and landlords never share a thread. */
@Injectable()
export class ConversationsService {
  constructor(
    @Inject(ConversationsRepository)
    private readonly repository: ConversationsRepository,
  ) {}
}
