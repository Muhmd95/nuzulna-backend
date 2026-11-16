import { Module } from '@nestjs/common';
import { ConversationsModule } from './internal/conversations/conversations.module.js';
import { MessagesModule } from './internal/messages/messages.module.js';
import { CommunicationFacade } from './communication.facade.js';

@Module({
  imports: [ConversationsModule, MessagesModule],
  providers: [CommunicationFacade],
  exports: [CommunicationFacade],
})
export class CommunicationModule {}
