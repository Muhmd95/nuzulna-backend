import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { staff_status } from '../../../../generated/prisma/enums.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import type {
  AvailableStaffSummary,
  StaffAvailabilityQuery,
} from '../../public/operations.types.js';
import { requiredStaffTypeForConcern } from '../assignments/domain/assignment-rules.js';
import {
  type GetOperationsStaffByIdQueryDto,
  type GetStaffScheduleQueryDto,
  type ListOperationsStaffQueryDto,
  ListOperationsStaffResponseDto,
  StaffDirectoryItemDto,
  StaffScheduleResponseDto,
} from './dto/schedules.dto.js';
import { SchedulesRepository } from './schedules.repository.js';
import type { StaffDirectoryWithAvailabilityRecord } from './schedules.types.js';

/** Business workflows for moderator staff dispatch lookup and staff schedule inspection. */
@Injectable()
export class SchedulesService {
  constructor(
    @Inject(SchedulesRepository)
    private readonly repository: SchedulesRepository,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async listStaff(
    query: ListOperationsStaffQueryDto,
  ): Promise<ListOperationsStaffResponseDto> {
    const requiredType =
      query.concern_code !== undefined
        ? requiredStaffTypeForConcern(query.concern_code)
        : undefined;

    if (
      query.staff_type !== undefined &&
      requiredType !== undefined &&
      query.staff_type !== requiredType
    ) {
      throw DomainError.validation(
        'STAFF_TYPE_MISMATCH',
        `Concern '${query.concern_code}' requires '${requiredType}' staff.`,
        {
          concern_code: query.concern_code,
          staff_type: query.staff_type,
        },
      );
    }

    const effectiveStaffType = query.staff_type ?? requiredType;

    const page = await this.repository.findStaffDirectory({
      status: query.status,
      limit: query.limit,
      ...(effectiveStaffType !== undefined
        ? { staffType: effectiveStaffType }
        : {}),
      ...(query.search !== undefined ? { search: query.search } : {}),
      ...(query.available_start !== undefined
        ? { availableStart: new Date(query.available_start) }
        : {}),
      ...(query.available_end !== undefined
        ? { availableEnd: new Date(query.available_end) }
        : {}),
      ...(query.after_created_at !== undefined
        ? { afterCreatedAt: new Date(query.after_created_at) }
        : {}),
      ...(query.after_staff_id !== undefined
        ? { afterStaffId: BigInt(query.after_staff_id) }
        : {}),
    });

    const last = page.items[page.items.length - 1];
    return ListOperationsStaffResponseDto.create({
      items: page.items.map(toStaffDirectoryItem),
      next_cursor:
        page.hasMore && last
          ? {
              after_created_at: last.created_at.toISOString(),
              after_staff_id: last.staff_id.toString(),
            }
          : null,
      has_more: page.hasMore,
    } satisfies ListOperationsStaffResponseDto);
  }

  async getStaffById(
    staffId: string,
    query: GetOperationsStaffByIdQueryDto,
  ): Promise<StaffDirectoryItemDto> {
    const record = await this.repository.findStaffById(
      BigInt(staffId),
      query.available_start !== undefined
        ? new Date(query.available_start)
        : undefined,
      query.available_end !== undefined
        ? new Date(query.available_end)
        : undefined,
    );

    return toStaffDirectoryItem(record);
  }

  async getMySchedule(
    actor: AuthenticatedUser,
    query: GetStaffScheduleQueryDto,
  ): Promise<StaffScheduleResponseDto> {
    return this.getStaffSchedule(actor, actor.userId, query);
  }

  async getStaffSchedule(
    actor: AuthenticatedUser,
    staffId: string,
    query: GetStaffScheduleQueryDto,
  ): Promise<StaffScheduleResponseDto> {
    const record = await this.repository.findStaffSchedule(
      BigInt(staffId),
      new Date(query.from),
      new Date(query.to),
    );

    this.logger.debug(
      { actorUserId: actor.userId, staffId, slotCount: record.slots.length },
      'Fetched staff schedule slots',
    );

    return StaffScheduleResponseDto.create({
      staff: {
        staff_id: record.staff.staff_id.toString(),
        display_name: record.staff.display_name,
        user_name: record.staff.user_name,
        staff_type: record.staff.staff_type,
        working_hours: record.staff.working_hours,
        staff_status: record.staff.staff_status,
      },
      from: query.from,
      to: query.to,
      slots: record.slots.map((slot) => ({
        assignment_id: slot.assignment_id.toString(),
        concern_code: slot.concern_code,
        work_status: slot.work_status,
        priority: slot.priority,
        scheduled_start: slot.scheduled_start.toISOString(),
        scheduled_end: slot.scheduled_end.toISOString(),
      })),
    } satisfies StaffScheduleResponseDto);
  }

  async getStaffAvailability(
    query: StaffAvailabilityQuery,
  ): Promise<readonly AvailableStaffSummary[]> {
    const requiredType =
      query.concernCode !== undefined
        ? requiredStaffTypeForConcern(query.concernCode)
        : undefined;
    const effectiveStaffType = query.staffType ?? requiredType;

    const page = await this.repository.findStaffDirectory({
      status: staff_status.active,
      limit: query.limit ?? 20,
      availableStart: query.availableStart,
      availableEnd: query.availableEnd,
      ...(effectiveStaffType !== undefined
        ? { staffType: effectiveStaffType }
        : {}),
    });

    return page.items.map((item) => ({
      staffId: item.staff_id,
      userName: item.user_name,
      displayName: item.display_name,
      staffType: item.staff_type,
      workingHours: item.working_hours,
      activeAssignmentsCount: item.active_assignments_count,
      conflictingSlotsCount: item.conflicting_slots_count ?? 0,
      isAvailableInWindow: item.is_available_in_window ?? true,
    }));
  }
}

function toStaffDirectoryItem(
  record: StaffDirectoryWithAvailabilityRecord,
): StaffDirectoryItemDto {
  return StaffDirectoryItemDto.create({
    staff_id: record.staff_id.toString(),
    user_name: record.user_name,
    email: record.email,
    phone_number: record.phone_number,
    display_name: record.display_name,
    profile_picture_url: record.profile_picture_url,
    job_title: record.job_title,
    staff_type: record.staff_type,
    working_hours: record.working_hours,
    staff_status: record.staff_status,
    account_status: record.account_status,
    active_assignments_count: record.active_assignments_count,
    in_progress_count: record.in_progress_count,
    completed_today_count: record.completed_today_count,
    ...(record.is_available_in_window !== undefined
      ? { is_available_in_window: record.is_available_in_window }
      : {}),
    ...(record.conflicting_slots_count !== undefined
      ? { conflicting_slots_count: record.conflicting_slots_count }
      : {}),
  } satisfies StaffDirectoryItemDto);
}
