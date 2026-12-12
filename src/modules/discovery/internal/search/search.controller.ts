import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../../identity/public/auth.decorators.js';
import {
  SearchListingsQueryDto,
  SearchListingsResponseDto,
} from './dto/search.dto.js';
import { SearchService } from './search.service.js';

/** Public accommodation listing search endpoints. */
@ApiTags('Discovery - Search')
@Controller()
export class SearchController {
  constructor(
    @Inject(SearchService)
    private readonly service: SearchService,
  ) {}

  @Public()
  @Get('discovery/search')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Search and list published property listings',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: SearchListingsResponseDto,
    description: 'Keyset-paginated published listings matching search criteria',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid query parameters',
  })
  async searchListings(
    @Query() query: SearchListingsQueryDto,
  ): Promise<SearchListingsResponseDto> {
    return this.service.searchListings(query);
  }
}
