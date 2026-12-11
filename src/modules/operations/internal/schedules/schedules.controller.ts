import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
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
  GetOperationsStaffByIdQueryDto,
  GetStaffScheduleQueryDto,
  ListOperationsStaffQueryDto,
  ListOperationsStaffResponseDto,
  StaffDirectoryItemDto,
  StaffIdParamDto,
  StaffScheduleResponseDto,
} from './dto/schedules.dto.js';
import { SchedulesService } from './schedules.service.js';

/** Staff dispatch directory and schedule slot routes. */
@ApiTags('Operations - Staff & Schedules')
@ApiBearerAuth('JWT-auth')
@Controller('operations')
export class SchedulesController {
  constructor(
    @Inject(SchedulesService)
    private readonly service: SchedulesService,
  ) {}

  @Get('staff')
  @Roles('moderator')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List staff directory for moderator dispatch (no HR fields)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListOperationsStaffResponseDto,
  })
  async listStaff(
    @Query() query: ListOperationsStaffQueryDto,
  ): Promise<ListOperationsStaffResponseDto> {
    return this.service.listStaff(query);
  }

  @Get('staff/:staffId')
  @Roles('moderator')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get single staff operational summary for moderator dispatch',
  })
  @ApiParam({ name: 'staffId', description: 'Target staff user ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: StaffDirectoryItemDto,
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Staff member not found',
  })
  async getStaffById(
    @Param() params: StaffIdParamDto,
    @Query() query: GetOperationsStaffByIdQueryDto,
  ): Promise<StaffDirectoryItemDto> {
    return this.service.getStaffById(params.staffId, query);
  }

  @Get('staff/:staffId/schedule')
  @Roles('moderator')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get scheduled assignment slots for a staff member',
  })
  @ApiParam({ name: 'staffId', description: 'Target staff user ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: StaffScheduleResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Staff member not found',
  })
  async getStaffSchedule(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: StaffIdParamDto,
    @Query() query: GetStaffScheduleQueryDto,
  ): Promise<StaffScheduleResponseDto> {
    return this.service.getStaffSchedule(actor, params.staffId, query);
  }

  @Get('me/schedule')
  @Roles('staff')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get scheduled assignment slots for the current staff member',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: StaffScheduleResponseDto,
  })
  async getMySchedule(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: GetStaffScheduleQueryDto,
  ): Promise<StaffScheduleResponseDto> {
    return this.service.getMySchedule(actor, query);
  }
}
