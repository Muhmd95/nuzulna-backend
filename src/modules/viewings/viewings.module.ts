import { Module } from '@nestjs/common';
import { ViewingRequestsModule } from './internal/requests/viewing-requests.module.js';
import { ViewingSchedulingModule } from './internal/scheduling/viewing-scheduling.module.js';
import { ViewingsFacade } from './viewings.facade.js';

@Module({
  imports: [ViewingRequestsModule, ViewingSchedulingModule],
  providers: [ViewingsFacade],
  exports: [ViewingsFacade],
})
export class ViewingsModule {}
