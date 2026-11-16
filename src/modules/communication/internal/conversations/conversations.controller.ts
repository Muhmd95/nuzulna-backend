import { Controller, Inject } from '@nestjs/common';
import { ConversationsService } from './conversations.service.js';

/** Conversation thread endpoints: create, list user threads, get thread details. */
@Controller('communication/conversations')
export class ConversationsController {
  constructor(
    @Inject(ConversationsService)
    private readonly service: ConversationsService,
  ) {}
}
