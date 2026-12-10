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
  Put,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  MAX_BATCH_UPLOAD_ASSETS,
  type MulterUploadedFile,
} from '../../../../platform/cloudinary/cloudinary.types.js';
import { createImageMulterOptions } from '../../../../platform/cloudinary/multer.config.js';
import {
  CurrentUser,
  Public,
  Roles,
} from '../../../identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import {
  AmenityIdParamDto,
  AmenityResponseDto,
  ApartmentAmenityParamsDto,
  ApartmentAmenityResponseDto,
  ApartmentDetailResponseDto,
  ApartmentIdParamDto,
  ApartmentPhotoResponseDto,
  ApartmentResponseDto,
  CreateAmenityDto,
  CreateApartmentDto,
  CreateRoomDto,
  ListAmenitiesQueryDto,
  ListAmenitiesResponseDto,
  ListApartmentAmenitiesResponseDto,
  ListApartmentPhotosResponseDto,
  ListApartmentsQueryDto,
  ListApartmentsResponseDto,
  ListMyApartmentsQueryDto,
  ListRoomsResponseDto,
  PhotoIdParamDto,
  ReorderApartmentPhotosDto,
  ReplaceApartmentAmenitiesDto,
  RoomParamsDto,
  RoomResponseDto,
  UpdateAmenityDto,
  UpdateApartmentAmenityDto,
  UpdateApartmentDto,
  UpdateApartmentPhotoDto,
  UpdateRoomDto,
  UploadApartmentPhotosBodyDto,
  UpsertApartmentAmenityDto,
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

  @Roles('admin')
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

  @Roles('admin')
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

  @Roles('admin')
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

  @Roles('landlord')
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

  @Roles('landlord')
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

  @Roles('staff', 'moderator', 'admin')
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

  @Roles('landlord', 'staff', 'moderator', 'admin')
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

  @Roles('landlord', 'admin')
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

  @Roles('landlord', 'admin')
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

  // =========================================================
  // Private Rooms
  // =========================================================

  @Roles('landlord', 'staff', 'moderator', 'admin')
  @Get('apartments/:apartmentId/rooms')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'List private rooms of an apartment' })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ListRoomsResponseDto })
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
  async listRooms(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
  ): Promise<ListRoomsResponseDto> {
    return this.service.listRooms(user, params.apartmentId);
  }

  @Roles('landlord', 'staff', 'moderator', 'admin')
  @Get('apartments/:apartmentId/rooms/:roomNumber')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Get a single private room by room number' })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiParam({ name: 'roomNumber', description: 'Room number within apartment' })
  @ApiResponse({ status: HttpStatus.OK, type: RoomResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId or roomNumber format',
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
    description: 'Apartment or room not found',
  })
  async getRoomByNumber(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RoomParamsDto,
  ): Promise<RoomResponseDto> {
    return this.service.getRoomByNumber(
      user,
      params.apartmentId,
      params.roomNumber,
    );
  }

  @Roles('landlord')
  @Post('apartments/:apartmentId/rooms')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Add a private room to an owned apartment' })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({ status: HttpStatus.CREATED, type: RoomResponseDto })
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
    description: 'Apartment owner access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Room number already exists in this apartment',
  })
  async createRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
    @Body() dto: CreateRoomDto,
  ): Promise<RoomResponseDto> {
    return this.service.createRoom(user, params.apartmentId, dto);
  }

  @Roles('landlord', 'admin')
  @Patch('apartments/:apartmentId/rooms/:roomNumber')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Partially update a private room (owner or admin)' })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiParam({ name: 'roomNumber', description: 'Room number within apartment' })
  @ApiResponse({ status: HttpStatus.OK, type: RoomResponseDto })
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
    description: 'Apartment or room not found',
  })
  async updateRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RoomParamsDto,
    @Body() dto: UpdateRoomDto,
  ): Promise<RoomResponseDto> {
    return this.service.updateRoom(
      user,
      params.apartmentId,
      params.roomNumber,
      dto,
    );
  }

  @Roles('landlord', 'admin')
  @Delete('apartments/:apartmentId/rooms/:roomNumber')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Delete a private room (owner or admin)' })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiParam({ name: 'roomNumber', description: 'Room number within apartment' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Room deleted',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId or roomNumber format',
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
    description: 'Apartment or room not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Room has historical contracts blocking deletion',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Room is targeted by an active published or paused listing',
  })
  async deleteRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RoomParamsDto,
  ): Promise<void> {
    await this.service.deleteRoom(user, params.apartmentId, params.roomNumber);
  }

  // =========================================================
  // Apartment Amenities
  // =========================================================

  @Roles('landlord', 'staff', 'moderator', 'admin')
  @Get('apartments/:apartmentId/amenities')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'List amenities linked to an apartment' })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListApartmentAmenitiesResponseDto,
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
    description: 'Owner, staff, moderator, or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  async listApartmentAmenities(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
  ): Promise<ListApartmentAmenitiesResponseDto> {
    return this.service.listApartmentAmenities(user, params.apartmentId);
  }

  @Roles('landlord', 'admin')
  @Put('apartments/:apartmentId/amenities')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Replace the full amenity set of an apartment (owner or admin)',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListApartmentAmenitiesResponseDto,
  })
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
    description: 'Apartment or catalog amenity not found',
  })
  async replaceApartmentAmenities(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
    @Body() dto: ReplaceApartmentAmenitiesDto,
  ): Promise<ListApartmentAmenitiesResponseDto> {
    return this.service.replaceApartmentAmenities(
      user,
      params.apartmentId,
      dto,
    );
  }

  @Roles('landlord', 'admin')
  @Put('apartments/:apartmentId/amenities/:amenityId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Attach or update a single apartment amenity (owner or admin)',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiParam({ name: 'amenityId', description: 'Catalog amenity ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ApartmentAmenityResponseDto })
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
    description: 'Apartment or catalog amenity not found',
  })
  async upsertApartmentAmenity(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentAmenityParamsDto,
    @Body() dto: UpsertApartmentAmenityDto,
  ): Promise<ApartmentAmenityResponseDto> {
    return this.service.upsertApartmentAmenity(
      user,
      params.apartmentId,
      params.amenityId,
      dto,
    );
  }

  @Roles('landlord', 'admin')
  @Patch('apartments/:apartmentId/amenities/:amenityId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Update the quantity of an existing apartment amenity (owner or admin)',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiParam({ name: 'amenityId', description: 'Catalog amenity ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ApartmentAmenityResponseDto })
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
    description: 'Apartment or apartment amenity link not found',
  })
  async updateApartmentAmenity(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentAmenityParamsDto,
    @Body() dto: UpdateApartmentAmenityDto,
  ): Promise<ApartmentAmenityResponseDto> {
    return this.service.updateApartmentAmenity(
      user,
      params.apartmentId,
      params.amenityId,
      dto,
    );
  }

  @Roles('landlord', 'admin')
  @Delete('apartments/:apartmentId/amenities/:amenityId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Remove an amenity link from an apartment (owner or admin)',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiParam({ name: 'amenityId', description: 'Catalog amenity ID' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Apartment amenity removed',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId or amenityId format',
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
    description: 'Apartment or apartment amenity link not found',
  })
  async deleteApartmentAmenity(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentAmenityParamsDto,
  ): Promise<void> {
    await this.service.deleteApartmentAmenity(
      user,
      params.apartmentId,
      params.amenityId,
    );
  }

  // =========================================================
  // Apartment Photos
  // =========================================================

  @Roles('landlord', 'staff', 'moderator', 'admin')
  @Get('apartments/:apartmentId/photos')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'List photos for an apartment' })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListApartmentPhotosResponseDto,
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
    description: 'Owner, staff, moderator, or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  async listApartmentPhotos(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
  ): Promise<ListApartmentPhotosResponseDto> {
    return this.service.listApartmentPhotos(user, params.apartmentId);
  }

  @Roles('landlord')
  @Post('apartments/:apartmentId/photos')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Upload one or more photos for an owned apartment',
    description:
      'Accepts 1-10 multipart images under the `files` field, converts and stores them in Cloudinary, and persists photo metadata.',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @UseInterceptors(
    FilesInterceptor(
      'files',
      MAX_BATCH_UPLOAD_ASSETS,
      createImageMulterOptions({ maxFiles: MAX_BATCH_UPLOAD_ASSETS }),
    ),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['files'],
      properties: {
        files: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
          description: 'Up to 10 apartment image files (jpeg, png, webp, avif)',
        },
        caption: {
          type: 'string',
          description: 'Optional photo caption',
        },
        display_order: {
          type: 'integer',
          minimum: 0,
          description: 'Optional starting zero-based display order',
        },
      },
    },
  })
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: ListApartmentPhotosResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Missing files, invalid metadata, or unsupported image type',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Apartment owner access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  @ApiResponse({
    status: HttpStatus.PAYLOAD_TOO_LARGE,
    description: 'Image exceeds the configured upload size limit',
  })
  async uploadApartmentPhotos(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
    @UploadedFiles() files: readonly MulterUploadedFile[] | undefined,
    @Body() dto: UploadApartmentPhotosBodyDto,
  ): Promise<ListApartmentPhotosResponseDto> {
    return this.service.uploadApartmentPhotos(
      user,
      params.apartmentId,
      files,
      dto,
    );
  }

  @Roles('landlord', 'admin')
  @Patch('apartments/:apartmentId/photos/reorder')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Bulk-reorder photos of an apartment (owner or admin)',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListApartmentPhotosResponseDto,
  })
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
    description: 'Apartment or one or more photos not found',
  })
  async reorderApartmentPhotos(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
    @Body() dto: ReorderApartmentPhotosDto,
  ): Promise<ListApartmentPhotosResponseDto> {
    return this.service.reorderApartmentPhotos(user, params.apartmentId, dto);
  }

  @Roles('landlord', 'admin')
  @Patch('apartments/:apartmentId/photos/:photoId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Update caption or display_order of an apartment photo',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiParam({ name: 'photoId', description: 'Apartment photo ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ApartmentPhotoResponseDto })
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
    description: 'Apartment or photo not found',
  })
  async updateApartmentPhoto(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: PhotoIdParamDto,
    @Body() dto: UpdateApartmentPhotoDto,
  ): Promise<ApartmentPhotoResponseDto> {
    return this.service.updateApartmentPhoto(
      user,
      params.apartmentId,
      params.photoId,
      dto,
    );
  }

  @Roles('landlord', 'admin')
  @Delete('apartments/:apartmentId/photos/:photoId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Delete an apartment photo (owner or admin)' })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiParam({ name: 'photoId', description: 'Apartment photo ID' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Apartment photo deleted',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId or photoId format',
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
    description: 'Apartment or photo not found',
  })
  async deleteApartmentPhoto(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: PhotoIdParamDto,
  ): Promise<void> {
    await this.service.deleteApartmentPhoto(
      user,
      params.apartmentId,
      params.photoId,
    );
  }
}
