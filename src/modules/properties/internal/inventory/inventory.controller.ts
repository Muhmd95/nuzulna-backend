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
  CreateAmenityDto,
  ListAmenitiesQueryDto,
  ListAmenitiesResponseDto,
  UpdateAmenityDto,
} from './dto/inventory.dto.js';
import { InventoryService } from './inventory.service.js';

@ApiTags('Properties - Inventory')
@Controller()
export class InventoryController {
  constructor(
    @Inject(InventoryService) private readonly service: InventoryService,
  ) {}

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
}
