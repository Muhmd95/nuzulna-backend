import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentUser,
  Public,
  Roles,
} from '../../../identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import {
  CreatePersonReviewDto,
  ListModerationPersonReviewsQueryDto,
  ListMyPersonReviewsQueryDto,
  ListPersonReviewsResponseDto,
  ListUserPersonReviewsQueryDto,
  PersonReviewResponseDto,
  ReviewedUserIdParamDto,
  ReviewIdParamDto,
  UpdatePersonReviewDto,
  UserRatingSummaryResponseDto,
} from './dto/people-reviews.dto.js';
import { PeopleReviewsService } from './people-reviews.service.js';

/** Co-tenant review routes: submit, browse, edit, delete, and moderate person reviews. */
@ApiTags('Reviews - People')
@Controller('reviews/people-reviews')
export class PeopleReviewsController {
  constructor(
    @Inject(PeopleReviewsService)
    private readonly service: PeopleReviewsService,
  ) {}

  @Roles('standard')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Submit a co-tenant review for an owned completed contract with overlapping stay',
  })
  @ApiResponse({ status: HttpStatus.CREATED, type: PersonReviewResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Standard role or contract ownership required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Contract not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'A person review for this user and contract already exists',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description:
      'Self-review forbidden, contract not completed, or no overlapping completed stay',
  })
  async createPersonReview(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePersonReviewDto,
  ): Promise<PersonReviewResponseDto> {
    return this.service.createPersonReview(user, dto);
  }

  @Roles('standard')
  @Get('me')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'List person reviews authored by the authenticated caller',
  })
  @ApiResponse({ status: HttpStatus.OK, type: ListPersonReviewsResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid query parameters',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Standard role required',
  })
  async listMyPersonReviews(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListMyPersonReviewsQueryDto,
  ): Promise<ListPersonReviewsResponseDto> {
    return this.service.listMyPersonReviews(user, query);
  }

  @Public()
  @Get('users/:userId/summary')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Get aggregate rating summary and per-criterion averages for a user (public)',
  })
  @ApiParam({ name: 'userId', description: 'Reviewed user ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: UserRatingSummaryResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid userId format',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'User not found',
  })
  async getUserRatingSummary(
    @Param() params: ReviewedUserIdParamDto,
  ): Promise<UserRatingSummaryResponseDto> {
    return this.service.getUserRatingSummary(params.userId);
  }

  @Public()
  @Get('users/:userId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List person reviews received by a user (public)',
  })
  @ApiParam({ name: 'userId', description: 'Reviewed user ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ListPersonReviewsResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid userId or query parameters',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'User not found',
  })
  async listUserPersonReviews(
    @Param() params: ReviewedUserIdParamDto,
    @Query() query: ListUserPersonReviewsQueryDto,
  ): Promise<ListPersonReviewsResponseDto> {
    return this.service.listUserPersonReviews(params.userId, query);
  }

  @Roles('moderator', 'admin')
  @Get('moderation')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'List person reviews in platform moderation queue',
  })
  @ApiResponse({ status: HttpStatus.OK, type: ListPersonReviewsResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid query parameters',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Moderator or admin role required',
  })
  async listModerationPersonReviews(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListModerationPersonReviewsQueryDto,
  ): Promise<ListPersonReviewsResponseDto> {
    return this.service.listModerationPersonReviews(user, query);
  }

  @Public()
  @Get(':reviewId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get single person review details (public)',
  })
  @ApiParam({ name: 'reviewId', description: 'Person review ID' })
  @ApiResponse({ status: HttpStatus.OK, type: PersonReviewResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid reviewId format',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Person review not found',
  })
  async getPersonReviewById(
    @Param() params: ReviewIdParamDto,
  ): Promise<PersonReviewResponseDto> {
    return this.service.getPersonReviewById(params.reviewId);
  }

  @Roles('standard')
  @Patch(':reviewId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Update own person review comment and/or sub-ratings',
  })
  @ApiParam({ name: 'reviewId', description: 'Person review ID' })
  @ApiResponse({ status: HttpStatus.OK, type: PersonReviewResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Review author access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Person review not found',
  })
  async updatePersonReview(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ReviewIdParamDto,
    @Body() dto: UpdatePersonReviewDto,
  ): Promise<PersonReviewResponseDto> {
    return this.service.updatePersonReview(user, params.reviewId, dto);
  }

  @Roles('standard', 'moderator', 'admin')
  @Delete(':reviewId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Delete own person review (author) or any review (moderator/admin)',
  })
  @ApiParam({ name: 'reviewId', description: 'Person review ID' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Person review deleted',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid reviewId format',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Review author, moderator, or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Person review not found',
  })
  async deletePersonReview(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ReviewIdParamDto,
  ): Promise<void> {
    await this.service.deletePersonReview(user, params.reviewId);
  }
}
