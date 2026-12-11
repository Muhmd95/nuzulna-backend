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
  ApartmentIdParamDto,
  CreateListingDto,
  ListApartmentListingsQueryDto,
  ListingDetailResponseDto,
  ListingIdParamDto,
  ListingResponseDto,
  ListListingsResponseDto,
  ListModerationListingsQueryDto,
  ListMyListingsQueryDto,
  ListPublicListingsQueryDto,
  ListPublicListingsResponseDto,
  UpdateListingDto,
  UpdateListingStatusDto,
} from './dto/listings.dto.js';
import { ListingsService } from './listings.service.js';

@ApiTags('Properties - Listings')
@Controller()
export class ListingsController {
  constructor(
    @Inject(ListingsService) private readonly service: ListingsService,
  ) {}

  // =========================================================
  // Landlord Listing Management & Mutations
  // =========================================================

  @Roles('landlord')
  @Post('listings')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Create and publish a listing for a verified owned apartment',
  })
  @ApiResponse({ status: HttpStatus.CREATED, type: ListingResponseDto })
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
    description: 'Apartment owner landlord access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'An active non-archived listing already exists for this target',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description:
      'Apartment has no passed verification or target room does not exist',
  })
  async createListing(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateListingDto,
  ): Promise<ListingResponseDto> {
    return this.service.createListing(user, dto);
  }

  @Roles('landlord')
  @Get('me/listings')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: "List the authenticated landlord's listings across all statuses",
  })
  @ApiResponse({ status: HttpStatus.OK, type: ListListingsResponseDto })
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
    description: 'Landlord role required',
  })
  async listMyListings(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListMyListingsQueryDto,
  ): Promise<ListListingsResponseDto> {
    return this.service.listMyListings(user, query);
  }

  @Roles('landlord', 'admin')
  @Patch('listings/:listingId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Partially update mutable listing terms (owner or admin)',
  })
  @ApiParam({ name: 'listingId', description: 'Listing ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ListingResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description:
      'Request validation failed or immutable fields provided in body',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Owner or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Listing not found',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Archived listings cannot be modified',
  })
  async updateListing(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ListingIdParamDto,
    @Body() dto: UpdateListingDto,
  ): Promise<ListingResponseDto> {
    return this.service.updateListing(user, params.listingId, dto);
  }

  @Roles('landlord', 'moderator', 'admin')
  @Patch('listings/:listingId/status')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Transition listing status (published <-> paused -> archived) by owner, moderator, or admin',
  })
  @ApiParam({ name: 'listingId', description: 'Listing ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ListingResponseDto })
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
    description: 'Owner, moderator, or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Listing not found',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description:
      'Invalid state transition, archived listing is terminal, or apartment is unverified on resume',
  })
  async updateListingStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ListingIdParamDto,
    @Body() dto: UpdateListingStatusDto,
  ): Promise<ListingResponseDto> {
    return this.service.updateListingStatus(user, params.listingId, dto);
  }

  @Roles('landlord', 'admin')
  @Delete('listings/:listingId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Delete a listing (owner or admin)' })
  @ApiParam({ name: 'listingId', description: 'Listing ID' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Listing deleted',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid listingId format',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Owner or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Listing not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'Listing has historical contracts blocking deletion; archive it instead',
  })
  async deleteListing(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ListingIdParamDto,
  ): Promise<void> {
    await this.service.deleteListing(user, params.listingId);
  }

  // =========================================================
  // Public Listing Catalog, Detail & Moderation Reads
  // =========================================================

  @Public()
  @Get('listings')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List published listings in the public catalog',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListPublicListingsResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid query parameters',
  })
  async listPublicListings(
    @Query() query: ListPublicListingsQueryDto,
  ): Promise<ListPublicListingsResponseDto> {
    return this.service.listPublicListings(query);
  }

  @Public()
  @Get('apartments/:apartmentId/listings')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List published listings for a specific apartment',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ListListingsResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId or query parameters',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  async listApartmentListings(
    @Param() params: ApartmentIdParamDto,
    @Query() query: ListApartmentListingsQueryDto,
  ): Promise<ListListingsResponseDto> {
    return this.service.listApartmentListings(params.apartmentId, query);
  }

  @Public()
  @Get('listings/:listingId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get full public details for a published listing',
  })
  @ApiParam({ name: 'listingId', description: 'Listing ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ListingDetailResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid listingId format',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Published listing not found',
  })
  async getPublicListingById(
    @Param() params: ListingIdParamDto,
  ): Promise<ListingDetailResponseDto> {
    return this.service.getPublicListingById(params.listingId);
  }

  @Roles('moderator', 'admin')
  @Get('moderation/listings')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'List platform-wide listings across all statuses (moderator/admin)',
  })
  @ApiResponse({ status: HttpStatus.OK, type: ListListingsResponseDto })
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
  async listModerationListings(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListModerationListingsQueryDto,
  ): Promise<ListListingsResponseDto> {
    return this.service.listModerationListings(user, query);
  }
}
