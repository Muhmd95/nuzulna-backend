import { Controller, Inject } from '@nestjs/common';
import { MessagesService } from './messages.service.js';

/** Thread messages endpoints: send message, list chronological messages for conversation. */
@Controller('communication/messages')
export class MessagesController {
  constructor(
    @Inject(MessagesService)
    private readonly service: MessagesService,
  ) {}
}
