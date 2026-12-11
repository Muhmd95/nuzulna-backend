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
  GetStaffScheduleQueryDto,
  ListOperationsStaffQueryDto,
  ListOperationsStaffResponseDto,
  StaffIdParamDto,
  StaffScheduleResponseDto,
} from './dto/schedules.dto.js';
import { SchedulesService } from './schedules.service.js';

/** Staff dispatch directory and schedule slot routes. */
@ApiTags('Operations - Staff & Schedules')
@ApiBearerAuth('JWT-auth')
@Controller('operations/staff')
export class SchedulesController {
  constructor(
    @Inject(SchedulesService)
    private readonly service: SchedulesService,
  ) {}

  @Get()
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

  @Get(':staffId/schedule')
  @Roles('moderator', 'staff')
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
}
