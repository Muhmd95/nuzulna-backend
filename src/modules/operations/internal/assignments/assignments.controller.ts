import {
  Body,
  Controller,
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
  Roles,
} from '../../../identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import { AssignmentsService } from './assignments.service.js';
import {
  AssignmentDetailResponseDto,
  AssignmentIdParamDto,
  AssignmentItemDto,
  CancelAssignmentDto,
  CreateAssignmentDto,
  ListAssignmentEventsQueryDto,
  ListAssignmentEventsResponseDto,
  ListAssignmentsQueryDto,
  ListAssignmentsResponseDto,
  ListMyAssignmentsQueryDto,
  ModeratorDashboardResponseDto,
  ReassignAssignmentDto,
  StaffCompleteAssignmentDto,
  StaffDashboardResponseDto,
  StaffNoShowAssignmentDto,
  StaffTransitionReasonDto,
  StaffTransitionVersionDto,
  UpdateAssignmentDto,
} from './dto/assignments.dto.js';

/** Moderator dispatch portal and staff assignment work queue routes. */
@ApiTags('Operations - Assignments')
@ApiBearerAuth('JWT-auth')
@Controller('operations')
export class AssignmentsController {
  constructor(
    @Inject(AssignmentsService)
    private readonly service: AssignmentsService,
  ) {}

  // =========================================================
  // Moderator Dashboard
  // =========================================================

  @Get('dashboard')
  @Roles('moderator')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get moderator dashboard overview (max 3 tasks & 3 active staff)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ModeratorDashboardResponseDto,
  })
  async getDashboard(
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<ModeratorDashboardResponseDto> {
    return this.service.getDashboard(actor);
  }

  // =========================================================
  // Staff Self Queue & Dashboard
  // =========================================================

  @Get('me/dashboard')
  @Roles('staff')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Get staff dashboard overview (counts, pending acceptance, upcoming schedule)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: StaffDashboardResponseDto,
  })
  async getStaffDashboard(
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<StaffDashboardResponseDto> {
    return this.service.getStaffDashboard(actor);
  }

  @Get('me/assignments')
  @Roles('staff')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List assignments assigned to current staff user' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListAssignmentsResponseDto,
  })
  async listMyAssignments(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListMyAssignmentsQueryDto,
  ): Promise<ListAssignmentsResponseDto> {
    return this.service.listMyAssignments(actor, query);
  }

  // =========================================================
  // Assignments CRUD & Moderator Dispatch
  // =========================================================

  @Post('assignments')
  @Roles('moderator')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create and assign a staff task' })
  @ApiResponse({ status: HttpStatus.CREATED, type: AssignmentItemDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Validation failed, inactive staff, or staff type mismatch',
  })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'Staff not found' })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Staff schedule conflict',
  })
  async createAssignment(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateAssignmentDto,
  ): Promise<AssignmentItemDto> {
    return this.service.createAssignment(actor, dto);
  }

  @Get('assignments')
  @Roles('moderator')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List and filter staff assignments' })
  @ApiResponse({ status: HttpStatus.OK, type: ListAssignmentsResponseDto })
  async listAssignments(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListAssignmentsQueryDto,
  ): Promise<ListAssignmentsResponseDto> {
    return this.service.listAssignments(actor, query);
  }

  @Get('assignments/:assignmentId')
  @Roles('moderator', 'staff')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get assignment detail and latest event' })
  @ApiParam({ name: 'assignmentId', description: 'Target assignment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AssignmentDetailResponseDto })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Assignment not found',
  })
  async getAssignmentById(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AssignmentIdParamDto,
  ): Promise<AssignmentDetailResponseDto> {
    return this.service.getAssignmentById(actor, params.assignmentId);
  }

  @Patch('assignments/:assignmentId')
  @Roles('moderator')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update open assignment metadata or schedule' })
  @ApiParam({ name: 'assignmentId', description: 'Target assignment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AssignmentItemDto })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Version conflict, closed status, or schedule overlap',
  })
  async updateAssignment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AssignmentIdParamDto,
    @Body() dto: UpdateAssignmentDto,
  ): Promise<AssignmentItemDto> {
    return this.service.updateAssignment(actor, params.assignmentId, dto);
  }

  @Post('assignments/:assignmentId/reassign')
  @Roles('moderator')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reassign task to another matching staff member' })
  @ApiParam({ name: 'assignmentId', description: 'Target assignment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AssignmentItemDto })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Version conflict, invalid status, or same staff target',
  })
  async reassignAssignment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AssignmentIdParamDto,
    @Body() dto: ReassignAssignmentDto,
  ): Promise<AssignmentItemDto> {
    return this.service.reassignAssignment(actor, params.assignmentId, dto);
  }

  @Post('assignments/:assignmentId/cancel')
  @Roles('moderator')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel an assignment with a closure reason' })
  @ApiParam({ name: 'assignmentId', description: 'Target assignment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AssignmentItemDto })
  async cancelAssignment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AssignmentIdParamDto,
    @Body() dto: CancelAssignmentDto,
  ): Promise<AssignmentItemDto> {
    return this.service.cancelAssignment(actor, params.assignmentId, dto);
  }

  @Get('assignments/:assignmentId/events')
  @Roles('moderator', 'staff')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List assignment lifecycle audit events' })
  @ApiParam({ name: 'assignmentId', description: 'Target assignment ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListAssignmentEventsResponseDto,
  })
  async listAssignmentEvents(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AssignmentIdParamDto,
    @Query() query: ListAssignmentEventsQueryDto,
  ): Promise<ListAssignmentEventsResponseDto> {
    return this.service.listAssignmentEvents(actor, params.assignmentId, query);
  }

  // =========================================================
  // Staff Lifecycle Actions
  // =========================================================

  @Post('assignments/:assignmentId/accept')
  @Roles('staff')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept assigned task' })
  @ApiParam({ name: 'assignmentId', description: 'Target assignment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AssignmentItemDto })
  async acceptAssignment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AssignmentIdParamDto,
    @Body() dto: StaffTransitionVersionDto,
  ): Promise<AssignmentItemDto> {
    return this.service.acceptAssignment(actor, params.assignmentId, dto);
  }

  @Post('assignments/:assignmentId/decline')
  @Roles('staff')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Decline assigned task with reason' })
  @ApiParam({ name: 'assignmentId', description: 'Target assignment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AssignmentItemDto })
  async declineAssignment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AssignmentIdParamDto,
    @Body() dto: StaffTransitionReasonDto,
  ): Promise<AssignmentItemDto> {
    return this.service.declineAssignment(actor, params.assignmentId, dto);
  }

  @Post('assignments/:assignmentId/start')
  @Roles('staff')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Start accepted task' })
  @ApiParam({ name: 'assignmentId', description: 'Target assignment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AssignmentItemDto })
  async startAssignment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AssignmentIdParamDto,
    @Body() dto: StaffTransitionVersionDto,
  ): Promise<AssignmentItemDto> {
    return this.service.startAssignment(actor, params.assignmentId, dto);
  }

  @Post('assignments/:assignmentId/complete')
  @Roles('staff')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Complete in-progress task with outcome summary' })
  @ApiParam({ name: 'assignmentId', description: 'Target assignment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AssignmentItemDto })
  async completeAssignment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AssignmentIdParamDto,
    @Body() dto: StaffCompleteAssignmentDto,
  ): Promise<AssignmentItemDto> {
    return this.service.completeAssignment(actor, params.assignmentId, dto);
  }

  @Post('assignments/:assignmentId/no-show')
  @Roles('staff')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark assignment as no-show' })
  @ApiParam({ name: 'assignmentId', description: 'Target assignment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AssignmentItemDto })
  async markNoShow(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AssignmentIdParamDto,
    @Body() dto: StaffNoShowAssignmentDto,
  ): Promise<AssignmentItemDto> {
    return this.service.markNoShow(actor, params.assignmentId, dto);
  }
}
