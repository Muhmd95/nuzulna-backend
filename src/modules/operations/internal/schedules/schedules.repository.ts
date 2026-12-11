import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import {
  account_status,
  staff_status,
} from '../../../../generated/prisma/enums.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import { ACTIVE_WORK_STATUSES } from '../assignments/domain/assignment-rules.js';
import type {
  ListOperationsStaffInput,
  ModeratorStaffDirectoryRecord,
  StaffDirectoryWithAvailabilityRecord,
  StaffScheduleHeaderRecord,
  StaffScheduleRecord,
  StaffScheduleSlotRecord,
} from './schedules.types.js';

const MODERATOR_STAFF_SELECT = {
  staff_id: true,
  user_name: true,
  email: true,
  phone_number: true,
  display_name: true,
  profile_picture_url: true,
  job_title: true,
  staff_type: true,
  working_hours: true,
  staff_status: true,
  account_status: true,
  active_assignments_count: true,
  in_progress_count: true,
  completed_today_count: true,
  created_at: true,
} satisfies Prisma.v_moderator_staff_directorySelect;

const STAFF_SCHEDULE_HEADER_SELECT = {
  staff_id: true,
  display_name: true,
  user_name: true,
  staff_type: true,
  working_hours: true,
  staff_status: true,
} satisfies Prisma.v_moderator_staff_directorySelect;

const SCHEDULE_SLOT_SELECT = {
  assignment_id: true,
  concern_code: true,
  work_status: true,
  priority: true,
  scheduled_start: true,
  scheduled_end: true,
} satisfies Prisma.staff_assignmentsSelect;

function mapSchedulesPersistenceError(error: unknown): never {
  const parsed = parsePrismaError(error);
  if (parsed?.kind === 'NOT_FOUND') {
    throw DomainError.notFound('STAFF_NOT_FOUND', 'Staff member not found.');
  }
  throw error;
}

/** Persistence layer for moderator staff dispatch views and scheduled availability slots. */
@Injectable()
export class SchedulesRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async findStaffDirectory(input: ListOperationsStaffInput): Promise<{
    readonly items: readonly StaffDirectoryWithAvailabilityRecord[];
    readonly hasMore: boolean;
  }> {
    try {
      const filters: Prisma.v_moderator_staff_directoryWhereInput[] = [
        { staff_status: input.status },
      ];

      if (input.status === staff_status.active) {
        filters.push({ account_status: account_status.active });
      }
      if (input.staffType !== undefined) {
        filters.push({ staff_type: input.staffType });
      }
      if (input.search !== undefined) {
        filters.push({
          OR: [
            { user_name: { contains: input.search, mode: 'insensitive' } },
            { display_name: { contains: input.search, mode: 'insensitive' } },
            { job_title: { contains: input.search, mode: 'insensitive' } },
          ],
        });
      }

      if (
        input.afterCreatedAt !== undefined &&
        input.afterStaffId !== undefined
      ) {
        filters.push({
          OR: [
            { created_at: { lt: input.afterCreatedAt } },
            {
              created_at: input.afterCreatedAt,
              staff_id: { lt: input.afterStaffId },
            },
          ],
        });
      }

      const rows: ModeratorStaffDirectoryRecord[] =
        await this.prisma.v_moderator_staff_directory.findMany({
          where: { AND: filters },
          orderBy: [{ created_at: 'desc' }, { staff_id: 'desc' }],
          take: input.limit + 1,
          select: MODERATOR_STAFF_SELECT,
        });

      const hasMore = rows.length > input.limit;
      const pageItems = hasMore ? rows.slice(0, input.limit) : rows;

      if (
        input.availableStart === undefined ||
        input.availableEnd === undefined ||
        pageItems.length === 0
      ) {
        return { items: pageItems, hasMore };
      }

      const conflictCounts = await this.countConflictingSlots(
        pageItems.map((item) => item.staff_id),
        input.availableStart,
        input.availableEnd,
      );

      const enriched: StaffDirectoryWithAvailabilityRecord[] = pageItems.map(
        (item) => {
          const conflicts = conflictCounts.get(item.staff_id) ?? 0;
          return {
            ...item,
            conflicting_slots_count: conflicts,
            is_available_in_window: conflicts === 0,
          };
        },
      );

      return { items: enriched, hasMore };
    } catch (error: unknown) {
      mapSchedulesPersistenceError(error);
    }
  }

  async findStaffById(
    staffId: bigint,
    availableStart?: Date,
    availableEnd?: Date,
  ): Promise<StaffDirectoryWithAvailabilityRecord> {
    try {
      const staff = await this.prisma.v_moderator_staff_directory.findFirst({
        where: { staff_id: staffId },
        select: MODERATOR_STAFF_SELECT,
      });

      if (!staff) {
        throw DomainError.notFound(
          'STAFF_NOT_FOUND',
          'Staff member not found.',
        );
      }

      if (availableStart === undefined || availableEnd === undefined) {
        return staff;
      }

      const conflictingCount = await this.prisma.staff_assignments.count({
        where: {
          staff_id: staffId,
          work_status: { in: [...ACTIVE_WORK_STATUSES] },
          scheduled_start: { not: null, lt: availableEnd },
          scheduled_end: { not: null, gt: availableStart },
        },
      });

      return {
        ...staff,
        conflicting_slots_count: conflictingCount,
        is_available_in_window: conflictingCount === 0,
      };
    } catch (error: unknown) {
      mapSchedulesPersistenceError(error);
    }
  }

  async findStaffSchedule(
    staffId: bigint,
    from: Date,
    to: Date,
  ): Promise<StaffScheduleRecord> {
    try {
      const staff: StaffScheduleHeaderRecord | null =
        await this.prisma.v_moderator_staff_directory.findUnique({
          where: { staff_id: staffId },
          select: STAFF_SCHEDULE_HEADER_SELECT,
        });

      if (!staff) {
        throw DomainError.notFound(
          'STAFF_NOT_FOUND',
          'Staff member not found.',
        );
      }

      const rawSlots = await this.prisma.staff_assignments.findMany({
        where: {
          staff_id: staffId,
          work_status: { in: [...ACTIVE_WORK_STATUSES] },
          scheduled_start: { not: null, lt: to },
          scheduled_end: { not: null, gt: from },
        },
        orderBy: [{ scheduled_start: 'asc' }, { assignment_id: 'asc' }],
        select: SCHEDULE_SLOT_SELECT,
      });

      const slots: StaffScheduleSlotRecord[] = rawSlots.filter(
        (
          slot,
        ): slot is typeof slot & {
          scheduled_start: Date;
          scheduled_end: Date;
        } => slot.scheduled_start !== null && slot.scheduled_end !== null,
      );

      return { staff, slots };
    } catch (error: unknown) {
      if (error instanceof DomainError) throw error;
      mapSchedulesPersistenceError(error);
    }
  }

  private async countConflictingSlots(
    staffIds: readonly bigint[],
    windowStart: Date,
    windowEnd: Date,
  ): Promise<Map<bigint, number>> {
    const grouped = await this.prisma.staff_assignments.groupBy({
      by: ['staff_id'],
      where: {
        staff_id: { in: [...staffIds] },
        work_status: { in: [...ACTIVE_WORK_STATUSES] },
        scheduled_start: { not: null, lt: windowEnd },
        scheduled_end: { not: null, gt: windowStart },
      },
      _count: { assignment_id: true },
    });

    const counts = new Map<bigint, number>();
    for (const row of grouped) {
      counts.set(row.staff_id, row._count.assignment_id);
    }
    return counts;
  }
}
