import { Module } from '@nestjs/common';
import { ViewingRequestsController } from './viewing-requests.controller.js';
import { ViewingRequestsService } from './viewing-requests.service.js';
import { ViewingRequestsRepository } from './viewing-requests.repository.js';

@Module({
  controllers: [ViewingRequestsController],
  providers: [ViewingRequestsService, ViewingRequestsRepository],
  exports: [ViewingRequestsService],
})
export class ViewingRequestsModule {}
