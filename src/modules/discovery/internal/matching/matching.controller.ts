import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../../identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import {
  MatchPeopleQueryDto,
  MatchPeopleResponseDto,
} from './dto/matching.dto.js';
import { MatchingService } from './matching.service.js';

/** People search and housemate compatibility matching endpoints. */
@ApiTags('Discovery - Matching')
@Controller()
export class MatchingController {
  constructor(
    @Inject(MatchingService) private readonly service: MatchingService,
  ) {}

  @Get('discovery/matching')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Search public profiles and compute housemate compatibility scores',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: MatchPeopleResponseDto,
    description:
      'Keyset-paginated list of public profiles with compatibility scores',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Query validation failed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing, invalid, or expired Bearer access token',
  })
  async matchPeople(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: MatchPeopleQueryDto,
  ): Promise<MatchPeopleResponseDto> {
    return this.service.matchPeople(user, query);
  }
}
