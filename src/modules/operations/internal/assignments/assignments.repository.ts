import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import {
  account_status,
  assignment_event_type,
  assignment_work_status,
  concern_type,
  staff_status,
  staff_type,
} from '../../../../generated/prisma/enums.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import {
  ACTIVE_WORK_STATUSES,
  STAFF_TRANSITION_RULES,
  canCancelFromStatus,
  canCompleteFromFacadeStatus,
  canReassignFromStatus,
  canStaffTransition,
  requiredStaffTypeForConcern,
} from './domain/assignment-rules.js';
import type {
  AssignmentEventRecord,
  AssignmentRecord,
  AssignmentSummaryRecord,
  CancelAssignmentRepoInput,
  CompleteAssignmentFromFacadeRepoInput,
  CreateAssignmentRepoInput,
  DashboardStaffPreviewRecord,
  DashboardTaskPreviewRecord,
  KeysetPage,
  ListAssignmentEventsRepoInput,
  ListAssignmentsRepoInput,
  ListStaffAssignmentsSummaryRepoInput,
  ModeratorDashboardDataRecord,
  ReassignAssignmentRepoInput,
  StaffDashboardDataRecord,
  StaffTargetRecord,
  StaffTransitionRepoInput,
  UpdateAssignmentRepoInput,
} from './assignments.types.js';

type DbClient = PrismaService | Prisma.TransactionClient;

const STAFF_TARGET_SELECT = {
  staff_id: true,
  status: true,
  staff_type: true,
  users: {
    select: {
      account_status: true,
      user_name: true,
      profiles: { select: { display_name: true } },
    },
  },
} satisfies Prisma.staffSelect;

const ASSIGNMENT_SUMMARY_SELECT = {
  assignment_id: true,
  concern_code: true,
  work_status: true,
  priority: true,
  staff_id: true,
  assigned_by_mod_id: true,
  scheduled_start: true,
  scheduled_end: true,
  due_at: true,
  row_version: true,
} satisfies Prisma.staff_assignmentsSelect;

const ASSIGNMENT_PRECHECK_SELECT = {
  assignment_id: true,
  concern_code: true,
  staff_id: true,
  work_status: true,
  row_version: true,
  scheduled_start: true,
  scheduled_end: true,
} satisfies Prisma.staff_assignmentsSelect;

const ASSIGNMENT_SELECT = {
  assignment_id: true,
  concern_code: true,
  work_status: true,
  priority: true,
  staff_id: true,
  assigned_by_mod_id: true,
  scheduled_start: true,
  scheduled_end: true,
  due_at: true,
  assigned_at: true,
  accepted_at: true,
  started_at: true,
  completed_at: true,
  closed_at: true,
  closure_reason: true,
  notes: true,
  outcome_summary: true,
  row_version: true,
  created_at: true,
  updated_at: true,
  staff: {
    select: {
      staff_type: true,
      users: {
        select: {
          user_name: true,
          profiles: { select: { display_name: true } },
        },
      },
    },
  },
} satisfies Prisma.staff_assignmentsSelect;

const ASSIGNMENT_EVENT_SELECT = {
  event_id: true,
  assignment_id: true,
  event_type: true,
  from_status: true,
  to_status: true,
  from_staff_id: true,
  to_staff_id: true,
  actor_user_id: true,
  note: true,
  occurred_at: true,
  users: {
    select: {
      user_name: true,
      profiles: { select: { display_name: true } },
    },
  },
} satisfies Prisma.assignment_eventsSelect;

const DASHBOARD_TASK_SELECT = {
  assignment_id: true,
  concern_code: true,
  work_status: true,
  priority: true,
  staff_id: true,
  scheduled_start: true,
  due_at: true,
  created_at: true,
  staff: {
    select: {
      staff_type: true,
      users: {
        select: {
          user_name: true,
          profiles: { select: { display_name: true } },
        },
      },
    },
  },
} satisfies Prisma.staff_assignmentsSelect;

const DASHBOARD_STAFF_SELECT = {
  staff_id: true,
  user_name: true,
  display_name: true,
  job_title: true,
  staff_type: true,
  working_hours: true,
  active_assignments_count: true,
  in_progress_count: true,
} satisfies Prisma.v_moderator_staff_directorySelect;

function toKeysetPage<T>(items: readonly T[], limit: number): KeysetPage<T> {
  const hasMore = items.length > limit;
  return {
    items: hasMore ? items.slice(0, limit) : items,
    hasMore,
  };
}

function mapAssignmentsPersistenceError(error: unknown): never {
  const parsed = parsePrismaError(error);
  if (parsed?.kind === 'NOT_FOUND') {
    throw DomainError.notFound('ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
  }
  if (parsed?.kind === 'FOREIGN_KEY') {
    if (parsed.target.includes('staff')) {
      throw DomainError.notFound('STAFF_NOT_FOUND', 'Staff member not found.');
    }
    if (parsed.target.includes('assigned_by')) {
      throw DomainError.forbidden(
        'MODERATOR_NOT_FOUND',
        'Moderator record not found.',
      );
    }
  }
  if (parsed?.kind === 'CHECK') {
    if (parsed.target.includes('window')) {
      throw DomainError.validation(
        'INVALID_SCHEDULE_WINDOW',
        'scheduled_end must be after scheduled_start.',
      );
    }
  }
  throw error;
}

function assertStaffEligibleForConcern(
  staff: StaffTargetRecord | null,
  concernCode: concern_type,
): asserts staff is StaffTargetRecord {
  if (!staff) {
    throw DomainError.notFound('STAFF_NOT_FOUND', 'Staff member not found.');
  }
  if (
    staff.status !== staff_status.active ||
    staff.users.account_status !== account_status.active
  ) {
    throw DomainError.validation(
      'STAFF_INACTIVE',
      'Staff member must be active to receive assignments.',
      { staff_id: staff.staff_id.toString() },
    );
  }
  const requiredType = requiredStaffTypeForConcern(concernCode);
  if (staff.staff_type !== requiredType) {
    throw DomainError.validation(
      'STAFF_TYPE_MISMATCH',
      `${concernCode} assignments require ${requiredType} staff.`,
      {
        concern_code: concernCode,
        staff_type: staff.staff_type,
        required_staff_type: requiredType,
      },
    );
  }
}

/** Persistence layer for staff assignments, dashboard previews, and lifecycle audit events. */
@Injectable()
export class AssignmentsRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async getModeratorDashboardData(
    moderatorId: bigint,
  ): Promise<ModeratorDashboardDataRecord> {
    try {
      const taskWhere: Prisma.staff_assignmentsWhereInput = {
        assigned_by_mod_id: moderatorId,
        work_status: { in: [...ACTIVE_WORK_STATUSES] },
      };

      const activeStaffWhere: Prisma.v_moderator_staff_directoryWhereInput = {
        staff_status: staff_status.active,
        account_status: account_status.active,
      };

      const [
        activeTasksCount,
        activeTasksPreview,
        staffTypeCounts,
        activeStaffPreview,
      ] = await Promise.all([
        this.prisma.staff_assignments.count({ where: taskWhere }),
        this.prisma.staff_assignments.findMany({
          where: taskWhere,
          orderBy: [{ created_at: 'desc' }, { assignment_id: 'desc' }],
          take: 3,
          select: DASHBOARD_TASK_SELECT,
        }),
        this.prisma.v_moderator_staff_directory.groupBy({
          by: ['staff_type'],
          where: activeStaffWhere,
          _count: { staff_id: true },
        }),
        this.prisma.v_moderator_staff_directory.findMany({
          where: activeStaffWhere,
          orderBy: [{ active_assignments_count: 'asc' }, { staff_id: 'desc' }],
          take: 3,
          select: DASHBOARD_STAFF_SELECT,
        }),
      ]);

      let fieldCount = 0;
      let officeCount = 0;
      for (const group of staffTypeCounts) {
        if (group.staff_type === staff_type.field) {
          fieldCount = group._count.staff_id;
        } else if (group.staff_type === staff_type.office) {
          officeCount = group._count.staff_id;
        }
      }

      return {
        activeTasksCount,
        activeTasksPreview:
          activeTasksPreview as readonly DashboardTaskPreviewRecord[],
        activeStaffCounts: {
          total: fieldCount + officeCount,
          field: fieldCount,
          office: officeCount,
        },
        activeStaffPreview:
          activeStaffPreview as readonly DashboardStaffPreviewRecord[],
      };
    } catch (error: unknown) {
      mapAssignmentsPersistenceError(error);
    }
  }

  async getStaffDashboardData(
    staffId: bigint,
  ): Promise<StaffDashboardDataRecord> {
    try {
      const staff = await this.prisma.v_moderator_staff_directory.findFirst({
        where: { staff_id: staffId },
        select: {
          staff_id: true,
          user_name: true,
          display_name: true,
          job_title: true,
          staff_type: true,
          working_hours: true,
          staff_status: true,
        },
      });

      if (!staff) {
        throw DomainError.notFound(
          'STAFF_NOT_FOUND',
          'Staff member not found.',
        );
      }

      const now = new Date();
      const startOfTodayUtc = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );

      const [
        assigned,
        accepted,
        inProgress,
        completedToday,
        pendingAcceptancePreview,
        upcomingSchedulePreview,
      ] = await Promise.all([
        this.prisma.staff_assignments.count({
          where: {
            staff_id: staffId,
            work_status: assignment_work_status.assigned,
          },
        }),
        this.prisma.staff_assignments.count({
          where: {
            staff_id: staffId,
            work_status: assignment_work_status.accepted,
          },
        }),
        this.prisma.staff_assignments.count({
          where: {
            staff_id: staffId,
            work_status: assignment_work_status.in_progress,
          },
        }),
        this.prisma.staff_assignments.count({
          where: {
            staff_id: staffId,
            work_status: assignment_work_status.completed,
            completed_at: { gte: startOfTodayUtc },
          },
        }),
        this.prisma.staff_assignments.findMany({
          where: {
            staff_id: staffId,
            work_status: assignment_work_status.assigned,
          },
          orderBy: [{ created_at: 'desc' }, { assignment_id: 'desc' }],
          take: 3,
          select: ASSIGNMENT_SELECT,
        }),
        this.prisma.staff_assignments.findMany({
          where: {
            staff_id: staffId,
            work_status: { in: [...ACTIVE_WORK_STATUSES] },
            scheduled_start: { gte: now },
          },
          orderBy: [{ scheduled_start: 'asc' }, { assignment_id: 'asc' }],
          take: 3,
          select: ASSIGNMENT_SELECT,
        }),
      ]);

      return {
        staff,
        counts: {
          assigned,
          accepted,
          in_progress: inProgress,
          completed_today: completedToday,
        },
        pendingAcceptancePreview,
        upcomingSchedulePreview,
      };
    } catch (error: unknown) {
      mapAssignmentsPersistenceError(error);
    }
  }

  async createAssignment(
    input: CreateAssignmentRepoInput,
    externalTx?: Prisma.TransactionClient,
  ): Promise<AssignmentRecord> {
    const precheckDb: DbClient = externalTx ?? this.prisma;
    const hasScheduleWindow =
      input.scheduledStart !== undefined && input.scheduledEnd !== undefined;

    try {
      const staff = await precheckDb.staff.findUnique({
        where: { staff_id: input.staffId },
        select: STAFF_TARGET_SELECT,
      });
      assertStaffEligibleForConcern(staff, input.concernCode);

      const performWrite = async (db: DbClient): Promise<AssignmentRecord> => {
        if (
          input.scheduledStart !== undefined &&
          input.scheduledEnd !== undefined
        ) {
          await this.assertNoScheduleConflict(
            db,
            input.staffId,
            input.scheduledStart,
            input.scheduledEnd,
          );
        }

        return await db.staff_assignments.create({
          data: {
            staff_id: input.staffId,
            assigned_by_mod_id: input.assignedByModId ?? null,
            concern_code: input.concernCode,
            work_status: assignment_work_status.assigned,
            priority: input.priority,
            scheduled_start: input.scheduledStart ?? null,
            scheduled_end: input.scheduledEnd ?? null,
            due_at: input.dueAt ?? null,
            notes: input.notes ?? null,
            assignment_events: {
              create: {
                event_type: assignment_event_type.created,
                from_status: null,
                to_status: assignment_work_status.assigned,
                from_staff_id: null,
                to_staff_id: input.staffId,
                actor_user_id: input.actorUserId ?? null,
                note: input.notes ?? null,
              },
            },
          },
          select: ASSIGNMENT_SELECT,
        });
      };

      if (externalTx) {
        return await performWrite(externalTx);
      }
      if (hasScheduleWindow) {
        return await this.prisma.$transaction(async (tx) => performWrite(tx));
      }
      return await performWrite(this.prisma);
    } catch (error: unknown) {
      if (error instanceof DomainError) throw error;
      mapAssignmentsPersistenceError(error);
    }
  }

  async findAssignments(
    input: ListAssignmentsRepoInput,
  ): Promise<KeysetPage<AssignmentRecord>> {
    try {
      const filters: Prisma.staff_assignmentsWhereInput[] = [];
      if (input.concernCode !== undefined) {
        filters.push({ concern_code: input.concernCode });
      }
      if (input.workStatuses !== undefined && input.workStatuses.length > 0) {
        filters.push({ work_status: { in: [...input.workStatuses] } });
      }
      if (input.priority !== undefined) {
        filters.push({ priority: input.priority });
      }
      if (input.staffId !== undefined) {
        filters.push({ staff_id: input.staffId });
      }
      if (input.assignedByModId !== undefined) {
        filters.push({ assigned_by_mod_id: input.assignedByModId });
      }
      if (input.scheduledFrom !== undefined) {
        filters.push({ scheduled_start: { gte: input.scheduledFrom } });
      }
      if (input.scheduledTo !== undefined) {
        filters.push({ scheduled_end: { lte: input.scheduledTo } });
      }
      if (
        input.afterCreatedAt !== undefined &&
        input.afterAssignmentId !== undefined
      ) {
        filters.push({
          OR: [
            { created_at: { lt: input.afterCreatedAt } },
            {
              created_at: input.afterCreatedAt,
              assignment_id: { lt: input.afterAssignmentId },
            },
          ],
        });
      }

      const rows = await this.prisma.staff_assignments.findMany({
        ...(filters.length > 0 ? { where: { AND: filters } } : {}),
        orderBy: [{ created_at: 'desc' }, { assignment_id: 'desc' }],
        take: input.limit + 1,
        select: ASSIGNMENT_SELECT,
      });

      return toKeysetPage(rows, input.limit);
    } catch (error: unknown) {
      mapAssignmentsPersistenceError(error);
    }
  }

  async findAssignmentSummariesByStaff(
    input: ListStaffAssignmentsSummaryRepoInput,
  ): Promise<readonly AssignmentSummaryRecord[]> {
    try {
      if (input.workStatuses !== undefined && input.workStatuses.length === 0) {
        return [];
      }

      const where: Prisma.staff_assignmentsWhereInput = {
        staff_id: input.staffId,
        ...(input.concernCode !== undefined
          ? { concern_code: input.concernCode }
          : {}),
        ...(input.workStatuses !== undefined
          ? { work_status: { in: [...input.workStatuses] } }
          : {}),
      };

      return await this.prisma.staff_assignments.findMany({
        where,
        orderBy: [{ created_at: 'desc' }, { assignment_id: 'desc' }],
        select: ASSIGNMENT_SUMMARY_SELECT,
      });
    } catch (error: unknown) {
      mapAssignmentsPersistenceError(error);
    }
  }

  async findAssignmentById(assignmentId: bigint): Promise<{
    readonly assignment: AssignmentRecord;
    readonly latestEvent: AssignmentEventRecord | null;
  } | null> {
    try {
      const [assignment, latestEvent] = await Promise.all([
        this.prisma.staff_assignments.findUnique({
          where: { assignment_id: assignmentId },
          select: ASSIGNMENT_SELECT,
        }),
        this.prisma.assignment_events.findFirst({
          where: { assignment_id: assignmentId },
          orderBy: [{ occurred_at: 'desc' }, { event_id: 'desc' }],
          select: ASSIGNMENT_EVENT_SELECT,
        }),
      ]);

      if (!assignment) {
        return null;
      }
      return { assignment, latestEvent };
    } catch (error: unknown) {
      mapAssignmentsPersistenceError(error);
    }
  }

  async updateAssignment(
    input: UpdateAssignmentRepoInput,
  ): Promise<AssignmentRecord> {
    try {
      const current = await this.prisma.staff_assignments.findUnique({
        where: { assignment_id: input.assignmentId },
        select: ASSIGNMENT_PRECHECK_SELECT,
      });
      if (!current) {
        throw DomainError.notFound(
          'ASSIGNMENT_NOT_FOUND',
          'Assignment not found.',
        );
      }
      if (current.row_version !== input.rowVersion) {
        throw DomainError.conflict(
          'ASSIGNMENT_VERSION_CONFLICT',
          'Assignment has been modified; refresh and retry.',
        );
      }
      if (!ACTIVE_WORK_STATUSES.includes(current.work_status)) {
        throw DomainError.conflict(
          'INVALID_ASSIGNMENT_TRANSITION',
          `Cannot edit assignment in '${current.work_status}' status.`,
        );
      }

      const nextStart =
        input.scheduledStart !== undefined
          ? input.scheduledStart
          : current.scheduled_start;
      const nextEnd =
        input.scheduledEnd !== undefined
          ? input.scheduledEnd
          : current.scheduled_end;

      return await this.runScheduledUpdate(
        input.assignmentId,
        input.rowVersion,
        current.staff_id,
        nextStart,
        nextEnd,
        {
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.scheduledStart !== undefined
            ? { scheduled_start: input.scheduledStart }
            : {}),
          ...(input.scheduledEnd !== undefined
            ? { scheduled_end: input.scheduledEnd }
            : {}),
          ...(input.dueAt !== undefined ? { due_at: input.dueAt } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          row_version: { increment: 1 },
        },
      );
    } catch (error: unknown) {
      if (error instanceof DomainError) throw error;
      mapAssignmentsPersistenceError(error);
    }
  }

  async reassignAssignment(
    input: ReassignAssignmentRepoInput,
  ): Promise<AssignmentRecord> {
    try {
      const [current, nextStaff] = await Promise.all([
        this.prisma.staff_assignments.findUnique({
          where: { assignment_id: input.assignmentId },
          select: ASSIGNMENT_PRECHECK_SELECT,
        }),
        this.prisma.staff.findUnique({
          where: { staff_id: input.toStaffId },
          select: STAFF_TARGET_SELECT,
        }),
      ]);

      if (!current) {
        throw DomainError.notFound(
          'ASSIGNMENT_NOT_FOUND',
          'Assignment not found.',
        );
      }
      if (current.row_version !== input.rowVersion) {
        throw DomainError.conflict(
          'ASSIGNMENT_VERSION_CONFLICT',
          'Assignment has been modified; refresh and retry.',
        );
      }
      if (!canReassignFromStatus(current.work_status)) {
        throw DomainError.conflict(
          'INVALID_ASSIGNMENT_TRANSITION',
          `Cannot reassign assignment in '${current.work_status}' status.`,
        );
      }
      if (input.toStaffId === current.staff_id) {
        throw DomainError.conflict(
          'SAME_STAFF_REASSIGNMENT',
          'Target staff member is already assigned to this task.',
        );
      }

      assertStaffEligibleForConcern(nextStaff, current.concern_code);

      const nextStart =
        input.scheduledStart !== undefined
          ? input.scheduledStart
          : current.scheduled_start;
      const nextEnd =
        input.scheduledEnd !== undefined
          ? input.scheduledEnd
          : current.scheduled_end;

      const now = new Date();
      return await this.runScheduledUpdate(
        input.assignmentId,
        input.rowVersion,
        input.toStaffId,
        nextStart,
        nextEnd,
        {
          staff: { connect: { staff_id: input.toStaffId } },
          work_status: assignment_work_status.assigned,
          assigned_at: now,
          accepted_at: null,
          started_at: null,
          completed_at: null,
          closed_at: null,
          closure_reason: null,
          outcome_summary: null,
          ...(input.scheduledStart !== undefined
            ? { scheduled_start: input.scheduledStart }
            : {}),
          ...(input.scheduledEnd !== undefined
            ? { scheduled_end: input.scheduledEnd }
            : {}),
          ...(input.dueAt !== undefined ? { due_at: input.dueAt } : {}),
          row_version: { increment: 1 },
          assignment_events: {
            create: {
              event_type: assignment_event_type.reassigned,
              from_status: current.work_status,
              to_status: assignment_work_status.assigned,
              from_staff_id: current.staff_id,
              to_staff_id: input.toStaffId,
              actor_user_id: input.actorUserId,
              note: input.reason,
            },
          },
        },
      );
    } catch (error: unknown) {
      if (error instanceof DomainError) throw error;
      mapAssignmentsPersistenceError(error);
    }
  }

  async cancelAssignment(
    input: CancelAssignmentRepoInput,
    externalTx?: Prisma.TransactionClient,
  ): Promise<AssignmentRecord> {
    const db: DbClient = externalTx ?? this.prisma;

    try {
      const current = await db.staff_assignments.findUnique({
        where: { assignment_id: input.assignmentId },
        select: ASSIGNMENT_SELECT,
      });
      if (!current) {
        throw DomainError.notFound(
          'ASSIGNMENT_NOT_FOUND',
          'Assignment not found.',
        );
      }
      if (
        input.rowVersion !== undefined &&
        current.row_version !== input.rowVersion
      ) {
        throw DomainError.conflict(
          'ASSIGNMENT_VERSION_CONFLICT',
          'Assignment has been modified; refresh and retry.',
        );
      }
      if (
        input.idempotentIfCancelled &&
        current.work_status === assignment_work_status.cancelled
      ) {
        return current;
      }
      if (!canCancelFromStatus(current.work_status)) {
        throw DomainError.conflict(
          'INVALID_ASSIGNMENT_TRANSITION',
          `Cannot cancel assignment in '${current.work_status}' status.`,
        );
      }

      const now = new Date();
      return await this.updateWithOptimisticLock(
        db,
        input.assignmentId,
        current.row_version,
        {
          work_status: assignment_work_status.cancelled,
          closed_at: now,
          closure_reason: input.closureReason,
          row_version: { increment: 1 },
          assignment_events: {
            create: {
              event_type: assignment_event_type.cancelled,
              from_status: current.work_status,
              to_status: assignment_work_status.cancelled,
              from_staff_id: null,
              to_staff_id: null,
              actor_user_id: input.actorUserId ?? null,
              note: input.closureReason,
            },
          },
        },
      );
    } catch (error: unknown) {
      if (error instanceof DomainError) throw error;
      mapAssignmentsPersistenceError(error);
    }
  }

  async completeAssignmentFromFacade(
    input: CompleteAssignmentFromFacadeRepoInput,
    externalTx?: Prisma.TransactionClient,
  ): Promise<AssignmentRecord> {
    const db: DbClient = externalTx ?? this.prisma;

    try {
      const current = await db.staff_assignments.findUnique({
        where: { assignment_id: input.assignmentId },
        select: ASSIGNMENT_SELECT,
      });
      if (!current) {
        throw DomainError.notFound(
          'ASSIGNMENT_NOT_FOUND',
          'Assignment not found.',
        );
      }
      if (current.work_status === assignment_work_status.completed) {
        return current;
      }
      if (!canCompleteFromFacadeStatus(current.work_status)) {
        throw DomainError.conflict(
          'INVALID_ASSIGNMENT_TRANSITION',
          `Cannot complete assignment in '${current.work_status}' status.`,
        );
      }

      const now = new Date();
      return await this.updateWithOptimisticLock(
        db,
        input.assignmentId,
        current.row_version,
        {
          work_status: assignment_work_status.completed,
          completed_at: now,
          closed_at: now,
          outcome_summary:
            input.outcomeSummary ?? current.outcome_summary ?? null,
          row_version: { increment: 1 },
          assignment_events: {
            create: {
              event_type: assignment_event_type.completed,
              from_status: current.work_status,
              to_status: assignment_work_status.completed,
              from_staff_id: null,
              to_staff_id: null,
              actor_user_id: input.actorUserId ?? null,
              note: input.outcomeSummary ?? null,
            },
          },
        },
      );
    } catch (error: unknown) {
      if (error instanceof DomainError) throw error;
      mapAssignmentsPersistenceError(error);
    }
  }

  async transitionAssignmentByStaff(
    input: StaffTransitionRepoInput,
  ): Promise<AssignmentRecord> {
    const rule = STAFF_TRANSITION_RULES[input.action];

    try {
      const current = await this.prisma.staff_assignments.findUnique({
        where: { assignment_id: input.assignmentId },
        select: { staff_id: true, work_status: true, row_version: true },
      });
      if (!current) {
        throw DomainError.notFound(
          'ASSIGNMENT_NOT_FOUND',
          'Assignment not found.',
        );
      }
      if (current.staff_id !== input.staffId) {
        throw DomainError.forbidden(
          'ASSIGNMENT_ACCESS_DENIED',
          'You are not assigned to this task.',
        );
      }
      if (current.row_version !== input.rowVersion) {
        throw DomainError.conflict(
          'ASSIGNMENT_VERSION_CONFLICT',
          'Assignment has been modified; refresh and retry.',
        );
      }
      if (!canStaffTransition(current.work_status, input.action)) {
        throw DomainError.conflict(
          'INVALID_ASSIGNMENT_TRANSITION',
          `Cannot perform '${input.action}' from '${current.work_status}' status.`,
        );
      }

      const now = new Date();
      let eventNote: string | null = null;
      const updateData: Prisma.staff_assignmentsUpdateInput = {
        work_status: rule.to,
        row_version: { increment: 1 },
      };

      if (input.action === 'accept') {
        updateData.accepted_at = now;
      } else if (input.action === 'decline') {
        updateData.closed_at = now;
        updateData.closure_reason = input.closureReason ?? null;
        eventNote = input.closureReason ?? null;
      } else if (input.action === 'start') {
        updateData.started_at = now;
      } else if (input.action === 'complete') {
        updateData.completed_at = now;
        updateData.closed_at = now;
        updateData.outcome_summary = input.outcomeSummary ?? null;
        eventNote = input.outcomeSummary ?? null;
      } else if (input.action === 'no_show') {
        updateData.closed_at = now;
        updateData.closure_reason = input.closureReason ?? null;
        if (input.outcomeSummary !== undefined) {
          updateData.outcome_summary = input.outcomeSummary;
        }
        eventNote = input.outcomeSummary ?? input.closureReason ?? null;
      }

      updateData.assignment_events = {
        create: {
          event_type: rule.eventType,
          from_status: current.work_status,
          to_status: rule.to,
          from_staff_id: null,
          to_staff_id: null,
          actor_user_id: input.staffId,
          note: eventNote,
        },
      };

      return await this.updateWithOptimisticLock(
        this.prisma,
        input.assignmentId,
        input.rowVersion,
        updateData,
      );
    } catch (error: unknown) {
      if (error instanceof DomainError) throw error;
      mapAssignmentsPersistenceError(error);
    }
  }

  async findAssignmentEvents(
    input: ListAssignmentEventsRepoInput,
  ): Promise<KeysetPage<AssignmentEventRecord> | null> {
    try {
      const exists = await this.prisma.staff_assignments.findUnique({
        where: { assignment_id: input.assignmentId },
        select: { staff_id: true },
      });
      if (!exists) {
        return null;
      }
      if (
        input.requireStaffId !== undefined &&
        exists.staff_id !== input.requireStaffId
      ) {
        throw DomainError.forbidden(
          'ASSIGNMENT_ACCESS_DENIED',
          'You can only view events for assignments assigned to you.',
        );
      }

      const filters: Prisma.assignment_eventsWhereInput[] = [
        { assignment_id: input.assignmentId },
      ];

      if (
        input.afterOccurredAt !== undefined &&
        input.afterEventId !== undefined
      ) {
        filters.push({
          OR: [
            { occurred_at: { lt: input.afterOccurredAt } },
            {
              occurred_at: input.afterOccurredAt,
              event_id: { lt: input.afterEventId },
            },
          ],
        });
      }

      const rows = await this.prisma.assignment_events.findMany({
        where: { AND: filters },
        orderBy: [{ occurred_at: 'desc' }, { event_id: 'desc' }],
        take: input.limit + 1,
        select: ASSIGNMENT_EVENT_SELECT,
      });

      return toKeysetPage(rows, input.limit);
    } catch (error: unknown) {
      if (error instanceof DomainError) throw error;
      mapAssignmentsPersistenceError(error);
    }
  }

  private async runScheduledUpdate(
    assignmentId: bigint,
    rowVersion: number,
    staffId: bigint,
    scheduledStart: Date | null,
    scheduledEnd: Date | null,
    data: Prisma.staff_assignmentsUpdateInput,
  ): Promise<AssignmentRecord> {
    if (scheduledStart === null || scheduledEnd === null) {
      return await this.updateWithOptimisticLock(
        this.prisma,
        assignmentId,
        rowVersion,
        data,
      );
    }

    if (scheduledEnd.getTime() <= scheduledStart.getTime()) {
      throw DomainError.validation(
        'INVALID_SCHEDULE_WINDOW',
        'scheduled_end must be after scheduled_start.',
      );
    }

    return await this.prisma.$transaction(async (tx) => {
      await this.assertNoScheduleConflict(
        tx,
        staffId,
        scheduledStart,
        scheduledEnd,
        assignmentId,
      );
      return await this.updateWithOptimisticLock(
        tx,
        assignmentId,
        rowVersion,
        data,
      );
    });
  }

  private async updateWithOptimisticLock(
    db: DbClient,
    assignmentId: bigint,
    rowVersion: number,
    data: Prisma.staff_assignmentsUpdateInput,
  ): Promise<AssignmentRecord> {
    try {
      return await db.staff_assignments.update({
        where: { assignment_id: assignmentId, row_version: rowVersion },
        data,
        select: ASSIGNMENT_SELECT,
      });
    } catch (error: unknown) {
      if (parsePrismaError(error)?.kind === 'NOT_FOUND') {
        throw DomainError.conflict(
          'ASSIGNMENT_VERSION_CONFLICT',
          'Assignment has been modified; refresh and retry.',
        );
      }
      throw error;
    }
  }

  private async assertNoScheduleConflict(
    db: DbClient,
    staffId: bigint,
    scheduledStart: Date,
    scheduledEnd: Date,
    excludeAssignmentId?: bigint,
  ): Promise<void> {
    const conflicts = await db.staff_assignments.count({
      where: {
        staff_id: staffId,
        work_status: { in: [...ACTIVE_WORK_STATUSES] },
        scheduled_start: { not: null, lt: scheduledEnd },
        scheduled_end: { not: null, gt: scheduledStart },
        ...(excludeAssignmentId !== undefined
          ? { assignment_id: { not: excludeAssignmentId } }
          : {}),
      },
    });

    if (conflicts > 0) {
      throw DomainError.conflict(
        'STAFF_SCHEDULE_CONFLICT',
        'Staff member already has an overlapping scheduled assignment.',
        { staff_id: staffId.toString() },
      );
    }
  }
}
