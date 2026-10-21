import { Module } from '@nestjs/common';
import { ExtensionsController } from './extensions.controller.js';
import { ExtensionsService } from './extensions.service.js';
import { ExtensionsRepository } from './extensions.repository.js';

@Module({
  controllers: [ExtensionsController],
  providers: [ExtensionsService, ExtensionsRepository],
  exports: [ExtensionsService],
})
export class ExtensionsModule {}
