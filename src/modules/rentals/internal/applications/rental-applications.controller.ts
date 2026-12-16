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
  ApplicationDecisionNoteDto,
  ApplicationIdParamDto,
  ApplicationResponseDto,
  AssignApplicationDto,
  CreateApplicationDto,
  ListApplicationsResponseDto,
  ListLandlordApplicationsQueryDto,
  ListModerationApplicationsQueryDto,
  ListMyApplicationsQueryDto,
  ListStaffApplicationsQueryDto,
  StaffApproveApplicationDto,
  StaffApproveApplicationResponseDto,
} from './dto/rental-applications.dto.js';
import { RentalApplicationsService } from './rental-applications.service.js';

@ApiTags('Rentals - Applications')
@ApiBearerAuth('JWT-auth')
@Controller('rentals')
export class RentalApplicationsController {
  constructor(
    @Inject(RentalApplicationsService)
    private readonly service: RentalApplicationsService,
  ) {}

  // =========================================================
  // Applicant (Standard) Endpoints
  // =========================================================

  @Roles('standard')
  @Post('applications')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Submit a rental application for a published listing with pre-flight availability check',
  })
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: ApplicationResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'Listing unavailable for requested dates or open application already exists',
  })
  async submitApplication(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateApplicationDto,
  ): Promise<ApplicationResponseDto> {
    return this.service.submitApplication(actor, dto);
  }

  @Roles('standard')
  @Get('applications/me')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List caller rental applications (keyset paginated)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListApplicationsResponseDto,
  })
  async listMyApplications(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListMyApplicationsQueryDto,
  ): Promise<ListApplicationsResponseDto> {
    return this.service.listMyApplications(actor, query);
  }

  @Roles('standard', 'landlord', 'staff', 'moderator', 'admin')
  @Get('applications/:applicationId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Get single rental application (scoped to applicant, property landlord, assigned staff, moderator, or admin)',
  })
  @ApiParam({ name: 'applicationId', description: 'Rental application ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ApplicationResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Caller does not have access to this application',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Rental application not found',
  })
  async getApplicationById(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ApplicationIdParamDto,
  ): Promise<ApplicationResponseDto> {
    return this.service.getApplicationById(actor, params.applicationId);
  }

  @Roles('standard')
  @Post('applications/:applicationId/withdraw')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Withdraw own pending or landlord-approved application (cancels linked staff assignment if any)',
  })
  @ApiParam({ name: 'applicationId', description: 'Rental application ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ApplicationResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Application cannot be withdrawn from its current status',
  })
  async withdrawApplication(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ApplicationIdParamDto,
    @Body() dto: ApplicationDecisionNoteDto,
  ): Promise<ApplicationResponseDto> {
    return this.service.withdrawApplication(actor, params.applicationId, dto);
  }

  // =========================================================
  // Landlord Decision Endpoints
  // =========================================================

  @Roles('landlord')
  @Get('landlord/applications')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'List incoming rental applications on owned listings with privacy-safe applicant summaries',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListApplicationsResponseDto,
  })
  async listLandlordApplications(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListLandlordApplicationsQueryDto,
  ): Promise<ListApplicationsResponseDto> {
    return this.service.listLandlordApplications(actor, query);
  }

  @Roles('landlord')
  @Post('landlord/applications/:applicationId/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Landlord approves pending application (pending -> landlord_approved)',
  })
  @ApiParam({ name: 'applicationId', description: 'Rental application ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ApplicationResponseDto,
  })
  async landlordApprove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ApplicationIdParamDto,
    @Body() dto: ApplicationDecisionNoteDto,
  ): Promise<ApplicationResponseDto> {
    return this.service.landlordApprove(actor, params.applicationId, dto);
  }

  @Roles('landlord')
  @Post('landlord/applications/:applicationId/refuse')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Landlord refuses pending application (pending -> refused)',
  })
  @ApiParam({ name: 'applicationId', description: 'Rental application ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ApplicationResponseDto,
  })
  async landlordRefuse(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ApplicationIdParamDto,
    @Body() dto: ApplicationDecisionNoteDto,
  ): Promise<ApplicationResponseDto> {
    return this.service.landlordRefuse(actor, params.applicationId, dto);
  }

  // =========================================================
  // Moderation Queue & Assignment Endpoints
  // =========================================================

  @Roles('moderator', 'admin')
  @Get('moderation/applications')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'List landlord-approved rental applications moderation queue (keyset paginated)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListApplicationsResponseDto,
  })
  async listModerationApplications(
    @Query() query: ListModerationApplicationsQueryDto,
  ): Promise<ListApplicationsResponseDto> {
    return this.service.listModerationApplications(query);
  }

  @Roles('moderator', 'admin')
  @Post('moderation/applications/:applicationId/assign')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Dispatch active office staff (concern_code = application) for a landlord-approved application',
  })
  @ApiParam({ name: 'applicationId', description: 'Rental application ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ApplicationResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'Application is not landlord_approved or already has an assigned staff member',
  })
  async assignApplication(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ApplicationIdParamDto,
    @Body() dto: AssignApplicationDto,
  ): Promise<ApplicationResponseDto> {
    return this.service.assignApplication(actor, params.applicationId, dto);
  }

  // =========================================================
  // Staff Queue & Final Decision Endpoints
  // =========================================================

  @Roles('staff')
  @Get('staff/applications')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List rental applications assigned to calling office staff user',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListApplicationsResponseDto,
  })
  async listStaffApplications(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListStaffApplicationsQueryDto,
  ): Promise<ListApplicationsResponseDto> {
    return this.service.listStaffApplications(actor, query);
  }

  @Roles('staff', 'moderator', 'admin')
  @Post('staff/applications/:applicationId/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Final approval (landlord_approved -> approved): atomically creates active contract, events, and completes assignment',
  })
  @ApiParam({ name: 'applicationId', description: 'Rental application ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: StaffApproveApplicationResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'Listing unavailable for confirmed dates or application is not landlord_approved',
  })
  async staffApprove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ApplicationIdParamDto,
    @Body() dto: StaffApproveApplicationDto,
  ): Promise<StaffApproveApplicationResponseDto> {
    return this.service.staffApprove(actor, params.applicationId, dto);
  }

  @Roles('staff', 'moderator', 'admin')
  @Post('staff/applications/:applicationId/refuse')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Final refusal (landlord_approved -> refused) and closes linked staff assignment',
  })
  @ApiParam({ name: 'applicationId', description: 'Rental application ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ApplicationResponseDto,
  })
  async staffRefuse(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ApplicationIdParamDto,
    @Body() dto: ApplicationDecisionNoteDto,
  ): Promise<ApplicationResponseDto> {
    return this.service.staffRefuse(actor, params.applicationId, dto);
  }
}
