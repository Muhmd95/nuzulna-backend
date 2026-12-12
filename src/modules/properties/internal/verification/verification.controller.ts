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
  ApartmentVerificationResponseDto,
  AssignVerificationDto,
  CancelVerificationRequestDto,
  CreateVerificationRequestDto,
  ListApartmentVerificationRequestsQueryDto,
  ListApartmentVerificationsResponseDto,
  ListModerationVerificationRequestsQueryDto,
  ListStaffVerificationRequestsQueryDto,
  ListVerificationRequestsResponseDto,
  RejectVerificationRequestDto,
  RequestIdParamDto,
  VerificationRequestResponseDto,
  VerifyApartmentDto,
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

  // =========================================================
  // Moderation Queue & Dispatch
  // =========================================================

  @Roles('moderator', 'admin')
  @Get('moderation/verification-requests')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List verification requests across apartments (moderator/admin)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListVerificationRequestsResponseDto,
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
  async listModerationVerificationRequests(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListModerationVerificationRequestsQueryDto,
  ): Promise<ListVerificationRequestsResponseDto> {
    return this.service.listModerationVerificationRequests(user, query);
  }

  @Roles('moderator', 'admin')
  @Post('moderation/verification-requests/:requestId/assign')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Dispatch field staff to a pending verification request (moderator/admin)',
  })
  @ApiParam({ name: 'requestId', description: 'Verification request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: VerificationRequestResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description:
      'Request validation failed, inactive staff, or staff type mismatch',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Moderator or admin role required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Verification request or target staff member not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Staff schedule conflict',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Verification request is not in pending status',
  })
  async assignVerificationRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: AssignVerificationDto,
  ): Promise<VerificationRequestResponseDto> {
    return this.service.assignVerificationRequest(user, params.requestId, dto);
  }

  // =========================================================
  // Staff Verification Workflow (/staff/...)
  // =========================================================

  @Roles('staff')
  @Get('staff/verification-requests')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List verification requests assigned to the calling staff member',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListVerificationRequestsResponseDto,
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
    description: 'Staff role required',
  })
  async listStaffVerificationRequests(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListStaffVerificationRequestsQueryDto,
  ): Promise<ListVerificationRequestsResponseDto> {
    return this.service.listStaffVerificationRequests(user, query);
  }

  @Roles('staff', 'moderator', 'admin')
  @Get('staff/verification-requests/:requestId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Get a single verification request for inspection (assigned staff, moderator, or admin)',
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
    description: 'Assigned staff, moderator, or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Verification request not found',
  })
  async getStaffVerificationRequestById(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
  ): Promise<VerificationRequestResponseDto> {
    return this.service.getStaffVerificationRequestById(user, params.requestId);
  }

  @Roles('staff', 'moderator', 'admin')
  @Post('staff/verification-requests/:requestId/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Approve apartment verification and record inspection report (assigned staff, moderator, or admin)',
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
    description: 'Assigned staff, moderator, or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Verification request not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Verification request already has an inspection record',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Verification request is not in assigned status',
  })
  async verifyVerificationRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: VerifyApartmentDto,
  ): Promise<VerificationRequestResponseDto> {
    return this.service.verifyVerificationRequest(user, params.requestId, dto);
  }

  @Roles('staff', 'moderator', 'admin')
  @Post('staff/verification-requests/:requestId/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Reject a verification request without creating an apartment_verifications row (assigned staff, moderator, or admin)',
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
    description: 'Assigned staff, moderator, or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Verification request not found',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Verification request is already completed or cancelled',
  })
  async rejectVerificationRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: RejectVerificationRequestDto,
  ): Promise<VerificationRequestResponseDto> {
    return this.service.rejectVerificationRequest(user, params.requestId, dto);
  }

  // =========================================================
  // Apartment Verified Records
  // =========================================================

  @Roles('landlord', 'staff', 'moderator', 'admin')
  @Get('apartments/:apartmentId/verifications')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'List passed verification inspection records for an apartment (newest first)',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListApartmentVerificationsResponseDto,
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
  async listApartmentVerifications(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
  ): Promise<ListApartmentVerificationsResponseDto> {
    return this.service.listApartmentVerifications(user, params.apartmentId);
  }

  @Roles('landlord', 'staff', 'moderator', 'admin')
  @Get('apartments/:apartmentId/verifications/latest')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get the latest passed verification record for an apartment',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ApartmentVerificationResponseDto,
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
    description: 'Apartment not found or never verified',
  })
  async getLatestApartmentVerification(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ApartmentIdParamDto,
  ): Promise<ApartmentVerificationResponseDto> {
    return this.service.getLatestApartmentVerification(
      user,
      params.apartmentId,
    );
  }
}
