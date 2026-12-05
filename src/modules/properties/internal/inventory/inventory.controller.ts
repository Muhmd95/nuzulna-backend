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
} from '../../../identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import {
  AmenityIdParamDto,
  AmenityResponseDto,
  ApartmentDetailResponseDto,
  ApartmentIdParamDto,
  ApartmentResponseDto,
  CreateAmenityDto,
  CreateApartmentDto,
  ListAmenitiesQueryDto,
  ListAmenitiesResponseDto,
  ListApartmentsQueryDto,
  ListApartmentsResponseDto,
  ListMyApartmentsQueryDto,
  UpdateAmenityDto,
  UpdateApartmentDto,
} from './dto/inventory.dto.js';
import { InventoryService } from './inventory.service.js';

@ApiTags('Properties - Inventory')
@Controller()
export class InventoryController {
  constructor(
    @Inject(InventoryService) private readonly service: InventoryService,
  ) {}

  // =========================================================
  // Apartments
  // =========================================================

  @Public()
  @Get('amenities')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List or search catalog amenities' })
  @ApiResponse({ status: HttpStatus.OK, type: ListAmenitiesResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid query parameters',
  })
  async listAmenities(
    @Query() query: ListAmenitiesQueryDto,
  ): Promise<ListAmenitiesResponseDto> {
    return this.service.listAmenities(query);
  }

  @Public()
  @Get('amenities/:amenityId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get a single catalog amenity by ID' })
  @ApiParam({ name: 'amenityId', description: 'Catalog amenity ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AmenityResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid amenityId format',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Amenity not found',
  })
  async getAmenityById(
    @Param() param: AmenityIdParamDto,
  ): Promise<AmenityResponseDto> {
    return this.service.getAmenityById(param.amenityId);
  }

  // TODO(authz): Verify account_status === 'active' and admins record via IdentityFacade once implemented.
  @Post('admin/amenities')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Create a new catalog amenity (admin only)' })
  @ApiResponse({ status: HttpStatus.CREATED, type: AmenityResponseDto })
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
    description: 'Admin role required',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Amenity name already exists',
  })
  async createAmenity(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateAmenityDto,
  ): Promise<AmenityResponseDto> {
    return this.service.createAmenity(user, dto);
  }

  // TODO(authz): Verify account_status === 'active' and admins record via IdentityFacade once implemented.
  @Patch('admin/amenities/:amenityId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Update a catalog amenity (admin only)' })
  @ApiParam({ name: 'amenityId', description: 'Catalog amenity ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AmenityResponseDto })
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
    description: 'Admin role required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Amenity not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Amenity name already exists',
  })
  async updateAmenity(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: AmenityIdParamDto,
    @Body() dto: UpdateAmenityDto,
  ): Promise<AmenityResponseDto> {
    return this.service.updateAmenity(user, params.amenityId, dto);
  }

  // TODO(authz): Verify account_status === 'active' and admins record via IdentityFacade once implemented.
  @Delete('admin/amenities/:amenityId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Delete a catalog amenity (admin only)' })
  @ApiParam({ name: 'amenityId', description: 'Catalog amenity ID' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Amenity deleted',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid amenityId format',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Admin role required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Amenity not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Amenity is still referenced by apartments',
  })
  async deleteAmenity(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: AmenityIdParamDto,
  ): Promise<void> {
    await this.service.deleteAmenity(user, params.amenityId);
  }

  // =========================================================
  // Apartments
  // =========================================================

  // TODO(authz): Verify account_status === 'active' and landlords record via IdentityFacade once implemented.
  @Post('apartments')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Create an apartment for the authenticated landlord',
  })
  @ApiResponse({ status: HttpStatus.CREATED, type: ApartmentResponseDto })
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
    description: 'Landlord role required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Landlord profile not found',
  })
  async createApartment(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateApartmentDto,
  ): Promise<ApartmentResponseDto> {
    return this.service.createApartment(user, dto);
  }

  // TODO(authz): Verify account_status === 'active' and landlords record via IdentityFacade once implemented.
  @Get('me/apartments')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: "List the authenticated landlord's own apartments",
  })
  @ApiResponse({ status: HttpStatus.OK, type: ListApartmentsResponseDto })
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
  async listMyApartments(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListMyApartmentsQueryDto,
  ): Promise<ListApartmentsResponseDto> {
    return this.service.listMyApartments(user, query);
  }

  // TODO(authz): Verify account_status === 'active' and staff/moderator/admin subtype via IdentityFacade once implemented.
  @Get('apartments')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'List platform-wide apartments directory (staff/moderator/admin)',
  })
  @ApiResponse({ status: HttpStatus.OK, type: ListApartmentsResponseDto })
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
    description: 'Staff, moderator, or admin role required',
  })
  async listAllApartments(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListApartmentsQueryDto,
  ): Promise<ListApartmentsResponseDto> {
    return this.service.listAllApartments(user, query);
  }

  // TODO(authz): Verify account_status === 'active' via IdentityFacade once implemented.
  @Get('apartments/:apartmentId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Get full apartment details with photos, rooms, and amenities',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ApartmentDetailResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId format',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Owner, staff, moderator, or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  async getApartmentById(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
  ): Promise<ApartmentDetailResponseDto> {
    return this.service.getApartmentById(user, params.apartmentId);
  }

  // TODO(authz): Verify account_status === 'active' via IdentityFacade once implemented.
  @Patch('apartments/:apartmentId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Partially update an apartment (owner or admin)' })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ApartmentResponseDto })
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
    description: 'Owner or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'bedroom_count cannot be lowered below existing rooms count',
  })
  async updateApartment(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
    @Body() dto: UpdateApartmentDto,
  ): Promise<ApartmentResponseDto> {
    return this.service.updateApartment(user, params.apartmentId, dto);
  }

  // TODO(authz): Verify account_status === 'active' via IdentityFacade once implemented.
  @Delete('apartments/:apartmentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Delete an apartment (owner or admin)' })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Apartment deleted',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId format',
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
    description: 'Apartment not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'Apartment has historical contracts blocking deletion; archive listings instead',
  })
  async deleteApartment(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
  ): Promise<void> {
    await this.service.deleteApartment(user, params.apartmentId);
  }
}
