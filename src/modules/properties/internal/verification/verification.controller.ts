import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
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
  Roles,
} from '../../../identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import {
  ApartmentIdParamDto,
  CancelVerificationRequestDto,
  CreateVerificationRequestDto,
  ListApartmentVerificationRequestsQueryDto,
  ListVerificationRequestsResponseDto,
  RequestIdParamDto,
  VerificationRequestResponseDto,
} from './dto/verification.dto.js';
import { VerificationService } from './verification.service.js';

@ApiTags('Properties - Verification')
@ApiBearerAuth('JWT-auth')
@Controller()
export class VerificationController {
  constructor(
    @Inject(VerificationService) private readonly service: VerificationService,
  ) {}

  // =========================================================
  // Landlord & Request Lifecycle
  // =========================================================

  @Roles('landlord')
  @Post('apartments/:apartmentId/verification-requests')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Submit a physical inspection verification request for an owned apartment',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: VerificationRequestResponseDto,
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
    description: 'Apartment owner landlord access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'An open verification request already exists for this apartment',
  })
  async createVerificationRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
    @Body() dto: CreateVerificationRequestDto,
  ): Promise<VerificationRequestResponseDto> {
    return this.service.createVerificationRequest(
      user,
      params.apartmentId,
      dto,
    );
  }

  @Roles('landlord', 'moderator', 'admin')
  @Get('apartments/:apartmentId/verification-requests')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List verification requests for an apartment (newest first)',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListVerificationRequestsResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId or query parameters',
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
    description: 'Apartment not found',
  })
  async listApartmentVerificationRequests(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
    @Query() query: ListApartmentVerificationRequestsQueryDto,
  ): Promise<ListVerificationRequestsResponseDto> {
    return this.service.listApartmentVerificationRequests(
      user,
      params.apartmentId,
      query,
    );
  }

  @Roles('landlord', 'moderator', 'admin')
  @Get('verification-requests/:requestId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get a single verification request (owner, moderator, or admin)',
  })
  @ApiParam({ name: 'requestId', description: 'Verification request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: VerificationRequestResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid requestId format',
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
    description: 'Verification request not found',
  })
  async getVerificationRequestById(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
  ): Promise<VerificationRequestResponseDto> {
    return this.service.getVerificationRequestById(user, params.requestId);
  }

  @Roles('landlord', 'moderator', 'admin')
  @Post('verification-requests/:requestId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Withdraw or cancel an open verification request (owner, moderator, or admin)',
  })
  @ApiParam({ name: 'requestId', description: 'Verification request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: VerificationRequestResponseDto,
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
    description: 'Owner, moderator, or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Verification request not found',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Verification request is already completed or cancelled',
  })
  async cancelVerificationRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: CancelVerificationRequestDto,
  ): Promise<VerificationRequestResponseDto> {
    return this.service.cancelVerificationRequest(user, params.requestId, dto);
  }
}
