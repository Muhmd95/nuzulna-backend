import { Module } from '@nestjs/common';
import { PropertiesModule } from '../../../properties/properties.module.js';
import { SearchController } from './search.controller.js';
import { SearchService } from './search.service.js';
import { SearchRepository } from './search.repository.js';

@Module({
  imports: [PropertiesModule],
  controllers: [SearchController],
  providers: [SearchService, SearchRepository],
  exports: [SearchService],
})
export class SearchModule {}
