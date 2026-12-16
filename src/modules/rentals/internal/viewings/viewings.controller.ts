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
  ApplicationIdParamDto,
  AssignViewingDto,
  CreateViewingRequestDto,
  ListLandlordViewingsQueryDto,
  ListModerationViewingsQueryDto,
  ListMyViewingsQueryDto,
  ListStaffViewingsQueryDto,
  ListViewingsResponseDto,
  RecordViewingOutcomeDto,
  RequestIdParamDto,
  ScheduleViewingDto,
  ViewingDecisionNoteDto,
  ViewingRequestResponseDto,
} from './dto/viewings.dto.js';
import { ViewingsService } from './viewings.service.js';

@ApiTags('Rentals - Viewings')
@ApiBearerAuth('JWT-auth')
@Controller('rentals')
export class ViewingsController {
  constructor(
    @Inject(ViewingsService)
    private readonly service: ViewingsService,
  ) {}

  // =========================================================
  // Applicant (Standard) Endpoints
  // =========================================================

  @Roles('standard')
  @Post('applications/:applicationId/viewing')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Request a property viewing for an open (pending or landlord_approved) rental application',
  })
  @ApiParam({ name: 'applicationId', description: 'Rental application ID' })
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: ViewingRequestResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'An open viewing request already exists or application status is not eligible',
  })
  async requestViewing(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ApplicationIdParamDto,
    @Body() dto: CreateViewingRequestDto,
  ): Promise<ViewingRequestResponseDto> {
    return this.service.requestViewing(actor, params.applicationId, dto);
  }

  @Roles('standard')
  @Get('viewings/me')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List caller viewing requests (keyset paginated)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListViewingsResponseDto,
  })
  async listMyViewings(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListMyViewingsQueryDto,
  ): Promise<ListViewingsResponseDto> {
    return this.service.listMyViewings(actor, query);
  }

  @Roles('standard', 'landlord', 'staff', 'moderator', 'admin')
  @Get('viewings/:requestId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Get single viewing request (scoped to applicant, property landlord, assigned staff, moderator, or admin)',
  })
  @ApiParam({ name: 'requestId', description: 'Viewing request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ViewingRequestResponseDto,
  })
  async getViewingById(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
  ): Promise<ViewingRequestResponseDto> {
    return this.service.getViewingById(actor, params.requestId);
  }

  @Roles('standard')
  @Post('viewings/:requestId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Cancel own open viewing request (pending, landlord_approved, or approved) and close any linked assignment/appointment',
  })
  @ApiParam({ name: 'requestId', description: 'Viewing request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ViewingRequestResponseDto,
  })
  async cancelViewing(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: ViewingDecisionNoteDto,
  ): Promise<ViewingRequestResponseDto> {
    return this.service.cancelViewing(actor, params.requestId, dto);
  }

  // =========================================================
  // Landlord Decision Endpoints
  // =========================================================

  @Roles('landlord')
  @Get('landlord/viewings')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'List viewing requests on owned listings with privacy-safe applicant summaries',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListViewingsResponseDto,
  })
  async listLandlordViewings(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListLandlordViewingsQueryDto,
  ): Promise<ListViewingsResponseDto> {
    return this.service.listLandlordViewings(actor, query);
  }

  @Roles('landlord')
  @Post('landlord/viewings/:requestId/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Landlord approves pending viewing request (pending -> landlord_approved)',
  })
  @ApiParam({ name: 'requestId', description: 'Viewing request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ViewingRequestResponseDto,
  })
  async landlordApprove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: ViewingDecisionNoteDto,
  ): Promise<ViewingRequestResponseDto> {
    return this.service.landlordApprove(actor, params.requestId, dto);
  }

  @Roles('landlord')
  @Post('landlord/viewings/:requestId/refuse')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Landlord refuses pending viewing request (pending -> refused)',
  })
  @ApiParam({ name: 'requestId', description: 'Viewing request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ViewingRequestResponseDto,
  })
  async landlordRefuse(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: ViewingDecisionNoteDto,
  ): Promise<ViewingRequestResponseDto> {
    return this.service.landlordRefuse(actor, params.requestId, dto);
  }

  // =========================================================
  // Moderation Queue & Assignment Endpoints
  // =========================================================

  @Roles('moderator', 'admin')
  @Get('moderation/viewings')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'List landlord-approved viewing requests moderation queue (keyset paginated)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListViewingsResponseDto,
  })
  async listModerationViewings(
    @Query() query: ListModerationViewingsQueryDto,
  ): Promise<ListViewingsResponseDto> {
    return this.service.listModerationViewings(query);
  }

  @Roles('moderator', 'admin')
  @Post('moderation/viewings/:requestId/assign')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Dispatch active office staff (concern_code = viewing) for a landlord-approved viewing request',
  })
  @ApiParam({ name: 'requestId', description: 'Viewing request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ViewingRequestResponseDto,
  })
  async assignViewing(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: AssignViewingDto,
  ): Promise<ViewingRequestResponseDto> {
    return this.service.assignViewing(actor, params.requestId, dto);
  }

  // =========================================================
  // Staff Queue, Scheduling, Outcome & Refusal Endpoints
  // =========================================================

  @Roles('staff')
  @Get('staff/viewings')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List viewing requests assigned to calling office staff user',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListViewingsResponseDto,
  })
  async listStaffViewings(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListStaffViewingsQueryDto,
  ): Promise<ListViewingsResponseDto> {
    return this.service.listStaffViewings(actor, query);
  }

  @Roles('staff', 'moderator', 'admin')
  @Post('staff/viewings/:requestId/schedule')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Schedule viewing appointment (landlord_approved -> approved) and create viewing_appointments row',
  })
  @ApiParam({ name: 'requestId', description: 'Viewing request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ViewingRequestResponseDto,
  })
  async scheduleViewing(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: ScheduleViewingDto,
  ): Promise<ViewingRequestResponseDto> {
    return this.service.scheduleViewing(actor, params.requestId, dto);
  }

  @Roles('staff', 'moderator', 'admin')
  @Post('staff/viewings/:requestId/outcome')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Record viewing appointment outcome (completed, no_show, or cancelled) and sync linked staff assignment',
  })
  @ApiParam({ name: 'requestId', description: 'Viewing request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ViewingRequestResponseDto,
  })
  async recordViewingOutcome(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: RecordViewingOutcomeDto,
  ): Promise<ViewingRequestResponseDto> {
    return this.service.recordViewingOutcome(actor, params.requestId, dto);
  }

  @Roles('staff', 'moderator', 'admin')
  @Post('staff/viewings/:requestId/refuse')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Refuse landlord-approved viewing request (landlord_approved -> refused) and cancel linked assignment',
  })
  @ApiParam({ name: 'requestId', description: 'Viewing request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ViewingRequestResponseDto,
  })
  async staffRefuse(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: ViewingDecisionNoteDto,
  ): Promise<ViewingRequestResponseDto> {
    return this.service.staffRefuse(actor, params.requestId, dto);
  }
}
