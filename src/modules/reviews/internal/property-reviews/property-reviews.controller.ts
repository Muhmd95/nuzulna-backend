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
  CreatePropertyReviewDto,
  ListApartmentPropertyReviewsQueryDto,
  ListModerationPropertyReviewsQueryDto,
  ListMyPropertyReviewsQueryDto,
  ListPropertyReviewsResponseDto,
  PropertyApartmentIdParamDto,
  PropertyRatingSummaryResponseDto,
  PropertyReviewIdParamDto,
  PropertyReviewResponseDto,
  UpdatePropertyReviewDto,
} from './dto/property-reviews.dto.js';
import { PropertyReviewsService } from './property-reviews.service.js';

/** Stay-verified property review endpoints: submission, public reads, moderation, and author edits. */
@ApiTags('Reviews - Property')
@Controller('reviews/property-reviews')
export class PropertyReviewsController {
  constructor(
    @Inject(PropertyReviewsService)
    private readonly service: PropertyReviewsService,
  ) {}

  @Roles('standard')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Submit a property review for an owned completed contract',
  })
  @ApiResponse({ status: HttpStatus.CREATED, type: PropertyReviewResponseDto })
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
    description: 'Standard role required or caller does not own contract',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Contract not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'A property review already exists for this contract',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Only completed contracts can be reviewed',
  })
  async createPropertyReview(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePropertyReviewDto,
  ): Promise<PropertyReviewResponseDto> {
    return this.service.createPropertyReview(user, dto);
  }

  @Roles('standard')
  @Get('me')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'List property reviews authored by the authenticated user',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListPropertyReviewsResponseDto,
  })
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
  async listMyPropertyReviews(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListMyPropertyReviewsQueryDto,
  ): Promise<ListPropertyReviewsResponseDto> {
    return this.service.listMyPropertyReviews(user, query);
  }

  @Public()
  @Get('apartments/:apartmentId/summary')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Get aggregate rating summary and per-criterion averages for an apartment (public)',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: PropertyRatingSummaryResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId format',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  async getApartmentRatingSummary(
    @Param() params: PropertyApartmentIdParamDto,
  ): Promise<PropertyRatingSummaryResponseDto> {
    return this.service.getApartmentRatingSummary(params.apartmentId);
  }

  @Public()
  @Get('apartments/:apartmentId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List property reviews for an apartment (public)',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListPropertyReviewsResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId or query parameters',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  async listApartmentPropertyReviews(
    @Param() params: PropertyApartmentIdParamDto,
    @Query() query: ListApartmentPropertyReviewsQueryDto,
  ): Promise<ListPropertyReviewsResponseDto> {
    return this.service.listApartmentPropertyReviews(params.apartmentId, query);
  }

  @Roles('moderator', 'admin')
  @Get('moderation')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'List platform-wide property reviews for moderation with optional filters',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListPropertyReviewsResponseDto,
  })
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
  async listModerationPropertyReviews(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListModerationPropertyReviewsQueryDto,
  ): Promise<ListPropertyReviewsResponseDto> {
    return this.service.listModerationPropertyReviews(user, query);
  }

  @Public()
  @Get(':reviewId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get a single property review with privacy-safe author summary',
  })
  @ApiParam({ name: 'reviewId', description: 'Property review ID' })
  @ApiResponse({ status: HttpStatus.OK, type: PropertyReviewResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid reviewId format',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Property review not found',
  })
  async getPropertyReviewById(
    @Param() params: PropertyReviewIdParamDto,
  ): Promise<PropertyReviewResponseDto> {
    return this.service.getPropertyReviewById(params.reviewId);
  }

  @Roles('standard')
  @Patch(':reviewId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Update own property review comment or sub-ratings (recomputes overall rating)',
  })
  @ApiParam({ name: 'reviewId', description: 'Property review ID' })
  @ApiResponse({ status: HttpStatus.OK, type: PropertyReviewResponseDto })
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
    description: 'Property review not found',
  })
  async updatePropertyReview(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: PropertyReviewIdParamDto,
    @Body() dto: UpdatePropertyReviewDto,
  ): Promise<PropertyReviewResponseDto> {
    return this.service.updatePropertyReview(user, params.reviewId, dto);
  }

  @Roles('standard', 'moderator', 'admin')
  @Delete(':reviewId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Delete a property review (author, moderator, or admin)',
  })
  @ApiParam({ name: 'reviewId', description: 'Property review ID' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Property review deleted',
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
    description: 'Author, moderator, or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Property review not found',
  })
  async deletePropertyReview(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: PropertyReviewIdParamDto,
  ): Promise<void> {
    return this.service.deletePropertyReview(user, params.reviewId);
  }
}
