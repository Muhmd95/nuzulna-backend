import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { Prisma } from '../../../../generated/prisma/client.js';
import {
  assignment_priority,
  type assignment_work_status,
} from '../../../../generated/prisma/enums.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import type {
  CancelStaffAssignmentInput,
  CompleteStaffAssignmentInput,
  CreateStaffAssignmentInput,
  ListStaffAssignmentsQuery,
  StaffAssignmentSummary,
} from '../../public/operations.types.js';
import { AssignmentsRepository } from './assignments.repository.js';
import type {
  AssignmentEventRecord,
  AssignmentRecord,
  AssignmentSummaryRecord,
  DashboardStaffPreviewRecord,
  DashboardTaskPreviewRecord,
} from './assignments.types.js';
import {
  ACTIVE_WORK_STATUSES,
  NEEDS_REASSIGN_STATUSES,
  type StaffTransitionAction,
} from './domain/assignment-rules.js';
import {
  AssignmentDetailResponseDto,
  AssignmentEventItemDto,
  AssignmentItemDto,
  type CancelAssignmentDto,
  type CreateAssignmentDto,
  type ListAssignmentEventsQueryDto,
  ListAssignmentEventsResponseDto,
  type ListAssignmentsQueryDto,
  ListAssignmentsResponseDto,
  type ListMyAssignmentsQueryDto,
  ModeratorDashboardResponseDto,
  type ReassignAssignmentDto,
  type StaffCompleteAssignmentDto,
  StaffDashboardResponseDto,
  type StaffNoShowAssignmentDto,
  type StaffTransitionReasonDto,
  type StaffTransitionVersionDto,
  type UpdateAssignmentDto,
} from './dto/assignments.dto.js';

/** Business workflows for moderator assignment dispatch, dashboard overview, and staff work queue. */
@Injectable()
export class AssignmentsService {
  constructor(
    @Inject(AssignmentsRepository)
    private readonly repository: AssignmentsRepository,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async getDashboard(
    actor: AuthenticatedUser,
  ): Promise<ModeratorDashboardResponseDto> {
    const data = await this.repository.getModeratorDashboardData(
      BigInt(actor.userId),
    );

    return ModeratorDashboardResponseDto.create({
      active_tasks_count: data.activeTasksCount,
      active_tasks_preview: data.activeTasksPreview.map(toDashboardTaskPreview),
      active_staff_counts: {
        total: data.activeStaffCounts.total,
        field: data.activeStaffCounts.field,
        office: data.activeStaffCounts.office,
      },
      active_staff_preview: data.activeStaffPreview.map(
        toDashboardStaffPreview,
      ),
    } satisfies ModeratorDashboardResponseDto);
  }

  async getStaffDashboard(
    actor: AuthenticatedUser,
  ): Promise<StaffDashboardResponseDto> {
    const data = await this.repository.getStaffDashboardData(
      BigInt(actor.userId),
    );

    return StaffDashboardResponseDto.create({
      staff: {
        staff_id: data.staff.staff_id.toString(),
        user_name: data.staff.user_name,
        display_name: data.staff.display_name,
        job_title: data.staff.job_title,
        staff_type: data.staff.staff_type,
        working_hours: data.staff.working_hours,
        staff_status: data.staff.staff_status,
      },
      counts: data.counts,
      pending_acceptance_preview:
        data.pendingAcceptancePreview.map(toAssignmentItem),
      upcoming_schedule_preview:
        data.upcomingSchedulePreview.map(toAssignmentItem),
    } satisfies StaffDashboardResponseDto);
  }

  async createAssignment(
    actor: AuthenticatedUser,
    dto: CreateAssignmentDto,
  ): Promise<AssignmentItemDto> {
    const modId = BigInt(actor.userId);
    const created = await this.repository.createAssignment({
      staffId: BigInt(dto.staff_id),
      assignedByModId: modId,
      actorUserId: modId,
      concernCode: dto.concern_code,
      priority: dto.priority,
      ...(dto.scheduled_start !== undefined
        ? { scheduledStart: new Date(dto.scheduled_start) }
        : {}),
      ...(dto.scheduled_end !== undefined
        ? { scheduledEnd: new Date(dto.scheduled_end) }
        : {}),
      ...(dto.due_at !== undefined ? { dueAt: new Date(dto.due_at) } : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
    });

    this.logger.log(
      {
        actorUserId: actor.userId,
        assignmentId: created.assignment_id.toString(),
        staffId: dto.staff_id,
        concernCode: dto.concern_code,
      },
      'Moderator created staff assignment',
    );
    return toAssignmentItem(created);
  }

  async createAssignmentFromFacade(
    input: CreateStaffAssignmentInput,
    tx?: Prisma.TransactionClient,
  ): Promise<StaffAssignmentSummary> {
    const created = await this.repository.createAssignment(
      {
        staffId: input.staffId,
        concernCode: input.concernCode,
        priority: input.priority ?? assignment_priority.normal,
        ...(input.assignedByModId !== undefined
          ? { assignedByModId: input.assignedByModId }
          : {}),
        ...(input.actorUserId !== undefined
          ? { actorUserId: input.actorUserId }
          : {}),
        ...(input.scheduledStart !== undefined
          ? { scheduledStart: input.scheduledStart }
          : {}),
        ...(input.scheduledEnd !== undefined
          ? { scheduledEnd: input.scheduledEnd }
          : {}),
        ...(input.dueAt !== undefined ? { dueAt: input.dueAt } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
      tx,
    );

    return toAssignmentSummary(created);
  }

  async getAssignmentSummary(
    assignmentId: bigint,
  ): Promise<StaffAssignmentSummary | null> {
    const result = await this.repository.findAssignmentById(assignmentId);
    return result ? toAssignmentSummary(result.assignment) : null;
  }

  async cancelAssignmentFromFacade(
    input: CancelStaffAssignmentInput,
    tx?: Prisma.TransactionClient,
  ): Promise<StaffAssignmentSummary> {
    const updated = await this.repository.cancelAssignment(
      {
        assignmentId: input.assignmentId,
        closureReason: input.closureReason,
        idempotentIfCancelled: true,
        ...(input.actorUserId !== undefined
          ? { actorUserId: input.actorUserId }
          : {}),
      },
      tx,
    );

    return toAssignmentSummary(updated);
  }

  async completeAssignmentFromFacade(
    input: CompleteStaffAssignmentInput,
    tx?: Prisma.TransactionClient,
  ): Promise<StaffAssignmentSummary> {
    const updated = await this.repository.completeAssignmentFromFacade(
      {
        assignmentId: input.assignmentId,
        ...(input.actorUserId !== undefined
          ? { actorUserId: input.actorUserId }
          : {}),
        ...(input.outcomeSummary !== undefined
          ? { outcomeSummary: input.outcomeSummary }
          : {}),
      },
      tx,
    );

    return toAssignmentSummary(updated);
  }

  async listStaffAssignmentsForFacade(
    query: ListStaffAssignmentsQuery,
  ): Promise<readonly StaffAssignmentSummary[]> {
    const rows = await this.repository.findAssignmentSummariesByStaff({
      staffId: query.staffId,
      ...(query.concernCode !== undefined
        ? { concernCode: query.concernCode }
        : {}),
      ...(query.workStatuses !== undefined
        ? { workStatuses: query.workStatuses }
        : {}),
    });

    return rows.map(toAssignmentSummary);
  }

  async listAssignments(
    actor: AuthenticatedUser,
    query: ListAssignmentsQueryDto,
  ): Promise<ListAssignmentsResponseDto> {
    const workStatuses = resolveWorkStatusFilter(query);

    const page = await this.repository.findAssignments({
      limit: query.limit,
      ...(query.concern_code !== undefined
        ? { concernCode: query.concern_code }
        : {}),
      ...(workStatuses !== undefined ? { workStatuses } : {}),
      ...(query.priority !== undefined ? { priority: query.priority } : {}),
      ...(query.staff_id !== undefined
        ? { staffId: BigInt(query.staff_id) }
        : {}),
      ...(query.mine === true ? { assignedByModId: BigInt(actor.userId) } : {}),
      ...(query.scheduled_from !== undefined
        ? { scheduledFrom: new Date(query.scheduled_from) }
        : {}),
      ...(query.scheduled_to !== undefined
        ? { scheduledTo: new Date(query.scheduled_to) }
        : {}),
      ...(query.after_created_at !== undefined
        ? { afterCreatedAt: new Date(query.after_created_at) }
        : {}),
      ...(query.after_assignment_id !== undefined
        ? { afterAssignmentId: BigInt(query.after_assignment_id) }
        : {}),
    });

    return buildAssignmentsPage(page);
  }

  async listMyAssignments(
    actor: AuthenticatedUser,
    query: ListMyAssignmentsQueryDto,
  ): Promise<ListAssignmentsResponseDto> {
    const workStatuses = resolveWorkStatusFilter(query);

    const page = await this.repository.findAssignments({
      staffId: BigInt(actor.userId),
      limit: query.limit,
      ...(query.concern_code !== undefined
        ? { concernCode: query.concern_code }
        : {}),
      ...(workStatuses !== undefined ? { workStatuses } : {}),
      ...(query.priority !== undefined ? { priority: query.priority } : {}),
      ...(query.scheduled_from !== undefined
        ? { scheduledFrom: new Date(query.scheduled_from) }
        : {}),
      ...(query.scheduled_to !== undefined
        ? { scheduledTo: new Date(query.scheduled_to) }
        : {}),
      ...(query.after_created_at !== undefined
        ? { afterCreatedAt: new Date(query.after_created_at) }
        : {}),
      ...(query.after_assignment_id !== undefined
        ? { afterAssignmentId: BigInt(query.after_assignment_id) }
        : {}),
    });

    return buildAssignmentsPage(page);
  }

  async getAssignmentById(
    actor: AuthenticatedUser,
    assignmentId: string,
  ): Promise<AssignmentDetailResponseDto> {
    const found = await this.repository.findAssignmentById(
      BigInt(assignmentId),
    );
    if (!found) {
      throw DomainError.notFound(
        'ASSIGNMENT_NOT_FOUND',
        'Assignment not found.',
      );
    }
    if (
      actor.roleType === 'staff' &&
      found.assignment.staff_id !== BigInt(actor.userId)
    ) {
      throw DomainError.forbidden(
        'ASSIGNMENT_ACCESS_DENIED',
        'You can only view assignments assigned to you.',
      );
    }

    return AssignmentDetailResponseDto.create({
      ...toAssignmentFields(found.assignment),
      latest_event: found.latestEvent
        ? toAssignmentEventItem(found.latestEvent)
        : null,
    } satisfies AssignmentDetailResponseDto);
  }

  async updateAssignment(
    actor: AuthenticatedUser,
    assignmentId: string,
    dto: UpdateAssignmentDto,
  ): Promise<AssignmentItemDto> {
    const updated = await this.repository.updateAssignment({
      assignmentId: BigInt(assignmentId),
      rowVersion: dto.row_version,
      ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
      ...(dto.scheduled_start !== undefined
        ? {
            scheduledStart:
              dto.scheduled_start === null
                ? null
                : new Date(dto.scheduled_start),
          }
        : {}),
      ...(dto.scheduled_end !== undefined
        ? {
            scheduledEnd:
              dto.scheduled_end === null ? null : new Date(dto.scheduled_end),
          }
        : {}),
      ...(dto.due_at !== undefined
        ? { dueAt: dto.due_at === null ? null : new Date(dto.due_at) }
        : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
    });

    this.logger.log(
      { actorUserId: actor.userId, assignmentId },
      'Moderator updated assignment details',
    );
    return toAssignmentItem(updated);
  }

  async reassignAssignment(
    actor: AuthenticatedUser,
    assignmentId: string,
    dto: ReassignAssignmentDto,
  ): Promise<AssignmentItemDto> {
    const updated = await this.repository.reassignAssignment({
      assignmentId: BigInt(assignmentId),
      actorUserId: BigInt(actor.userId),
      toStaffId: BigInt(dto.to_staff_id),
      reason: dto.reason,
      rowVersion: dto.row_version,
      ...(dto.scheduled_start !== undefined
        ? {
            scheduledStart:
              dto.scheduled_start === null
                ? null
                : new Date(dto.scheduled_start),
          }
        : {}),
      ...(dto.scheduled_end !== undefined
        ? {
            scheduledEnd:
              dto.scheduled_end === null ? null : new Date(dto.scheduled_end),
          }
        : {}),
      ...(dto.due_at !== undefined
        ? { dueAt: dto.due_at === null ? null : new Date(dto.due_at) }
        : {}),
    });

    this.logger.log(
      {
        actorUserId: actor.userId,
        assignmentId,
        toStaffId: dto.to_staff_id,
      },
      'Moderator reassigned staff assignment',
    );
    return toAssignmentItem(updated);
  }

  async cancelAssignment(
    actor: AuthenticatedUser,
    assignmentId: string,
    dto: CancelAssignmentDto,
  ): Promise<AssignmentItemDto> {
    const updated = await this.repository.cancelAssignment({
      assignmentId: BigInt(assignmentId),
      actorUserId: BigInt(actor.userId),
      closureReason: dto.closure_reason,
      rowVersion: dto.row_version,
    });

    this.logger.log(
      { actorUserId: actor.userId, assignmentId },
      'Moderator cancelled staff assignment',
    );
    return toAssignmentItem(updated);
  }

  async listAssignmentEvents(
    actor: AuthenticatedUser,
    assignmentId: string,
    query: ListAssignmentEventsQueryDto,
  ): Promise<ListAssignmentEventsResponseDto> {
    const page = await this.repository.findAssignmentEvents({
      assignmentId: BigInt(assignmentId),
      limit: query.limit,
      ...(actor.roleType === 'staff'
        ? { requireStaffId: BigInt(actor.userId) }
        : {}),
      ...(query.after_occurred_at !== undefined
        ? { afterOccurredAt: new Date(query.after_occurred_at) }
        : {}),
      ...(query.after_event_id !== undefined
        ? { afterEventId: BigInt(query.after_event_id) }
        : {}),
    });

    if (!page) {
      throw DomainError.notFound(
        'ASSIGNMENT_NOT_FOUND',
        'Assignment not found.',
      );
    }

    const last = page.items[page.items.length - 1];
    return ListAssignmentEventsResponseDto.create({
      items: page.items.map(toAssignmentEventItem),
      next_cursor:
        page.hasMore && last
          ? {
              after_occurred_at: last.occurred_at.toISOString(),
              after_event_id: last.event_id.toString(),
            }
          : null,
      has_more: page.hasMore,
    } satisfies ListAssignmentEventsResponseDto);
  }

  async acceptAssignment(
    actor: AuthenticatedUser,
    assignmentId: string,
    dto: StaffTransitionVersionDto,
  ): Promise<AssignmentItemDto> {
    return this.executeStaffTransition(actor, assignmentId, 'accept', {
      rowVersion: dto.row_version,
    });
  }

  async declineAssignment(
    actor: AuthenticatedUser,
    assignmentId: string,
    dto: StaffTransitionReasonDto,
  ): Promise<AssignmentItemDto> {
    return this.executeStaffTransition(actor, assignmentId, 'decline', {
      rowVersion: dto.row_version,
      closureReason: dto.closure_reason,
    });
  }

  async startAssignment(
    actor: AuthenticatedUser,
    assignmentId: string,
    dto: StaffTransitionVersionDto,
  ): Promise<AssignmentItemDto> {
    return this.executeStaffTransition(actor, assignmentId, 'start', {
      rowVersion: dto.row_version,
    });
  }

  async completeAssignment(
    actor: AuthenticatedUser,
    assignmentId: string,
    dto: StaffCompleteAssignmentDto,
  ): Promise<AssignmentItemDto> {
    return this.executeStaffTransition(actor, assignmentId, 'complete', {
      rowVersion: dto.row_version,
      outcomeSummary: dto.outcome_summary,
    });
  }

  async markNoShow(
    actor: AuthenticatedUser,
    assignmentId: string,
    dto: StaffNoShowAssignmentDto,
  ): Promise<AssignmentItemDto> {
    return this.executeStaffTransition(actor, assignmentId, 'no_show', {
      rowVersion: dto.row_version,
      closureReason: dto.closure_reason,
      ...(dto.outcome_summary !== undefined
        ? { outcomeSummary: dto.outcome_summary }
        : {}),
    });
  }

  private async executeStaffTransition(
    actor: AuthenticatedUser,
    assignmentId: string,
    action: StaffTransitionAction,
    payload: {
      readonly rowVersion: number;
      readonly closureReason?: string | undefined;
      readonly outcomeSummary?: string | undefined;
    },
  ): Promise<AssignmentItemDto> {
    const updated = await this.repository.transitionAssignmentByStaff({
      assignmentId: BigInt(assignmentId),
      staffId: BigInt(actor.userId),
      action,
      rowVersion: payload.rowVersion,
      ...(payload.closureReason !== undefined
        ? { closureReason: payload.closureReason }
        : {}),
      ...(payload.outcomeSummary !== undefined
        ? { outcomeSummary: payload.outcomeSummary }
        : {}),
    });

    this.logger.log(
      { actorUserId: actor.userId, assignmentId, action },
      'Staff updated assignment lifecycle state',
    );
    return toAssignmentItem(updated);
  }
}

function resolveWorkStatusFilter(query: {
  readonly work_status?: readonly string[] | undefined;
  readonly active?: boolean | undefined;
  readonly needs_reassign?: boolean | undefined;
}): readonly assignment_work_status[] | undefined {
  let allowed: Set<assignment_work_status> | undefined;

  if (query.work_status !== undefined) {
    allowed = new Set(query.work_status as readonly assignment_work_status[]);
  }
  if (query.active === true) {
    const activeSet = new Set(ACTIVE_WORK_STATUSES);
    allowed = allowed
      ? new Set([...allowed].filter((s) => activeSet.has(s)))
      : activeSet;
  }
  if (query.needs_reassign === true) {
    const reassignSet = new Set(NEEDS_REASSIGN_STATUSES);
    allowed = allowed
      ? new Set([...allowed].filter((s) => reassignSet.has(s)))
      : reassignSet;
  }

  return allowed ? [...allowed] : undefined;
}

function buildAssignmentsPage(page: {
  readonly items: readonly AssignmentRecord[];
  readonly hasMore: boolean;
}): ListAssignmentsResponseDto {
  const last = page.items[page.items.length - 1];
  return ListAssignmentsResponseDto.create({
    items: page.items.map(toAssignmentItem),
    next_cursor:
      page.hasMore && last
        ? {
            after_created_at: last.created_at.toISOString(),
            after_assignment_id: last.assignment_id.toString(),
          }
        : null,
    has_more: page.hasMore,
  } satisfies ListAssignmentsResponseDto);
}

function resolveStaffName(staff: {
  readonly users: {
    readonly user_name: string;
    readonly profiles: { readonly display_name: string } | null;
  };
}): string {
  return staff.users.profiles?.display_name ?? staff.users.user_name;
}

function toDashboardTaskPreview(record: DashboardTaskPreviewRecord) {
  return {
    assignment_id: record.assignment_id.toString(),
    concern_code: record.concern_code,
    work_status: record.work_status as 'assigned' | 'accepted' | 'in_progress',
    priority: record.priority,
    staff_id: record.staff_id.toString(),
    staff_name: resolveStaffName(record.staff),
    staff_type: record.staff.staff_type,
    scheduled_start: record.scheduled_start
      ? record.scheduled_start.toISOString()
      : null,
    due_at: record.due_at ? record.due_at.toISOString() : null,
    created_at: record.created_at.toISOString(),
  };
}

function toDashboardStaffPreview(record: DashboardStaffPreviewRecord) {
  return {
    staff_id: record.staff_id.toString(),
    user_name: record.user_name,
    display_name: record.display_name,
    job_title: record.job_title,
    staff_type: record.staff_type,
    working_hours: record.working_hours,
    active_assignments_count: record.active_assignments_count,
    in_progress_count: record.in_progress_count,
  };
}

function toAssignmentFields(record: AssignmentRecord) {
  return {
    assignment_id: record.assignment_id.toString(),
    concern_code: record.concern_code,
    work_status: record.work_status,
    priority: record.priority,
    staff_id: record.staff_id.toString(),
    staff_name: resolveStaffName(record.staff),
    staff_type: record.staff.staff_type,
    assigned_by_mod_id:
      record.assigned_by_mod_id !== null
        ? record.assigned_by_mod_id.toString()
        : null,
    scheduled_start: record.scheduled_start
      ? record.scheduled_start.toISOString()
      : null,
    scheduled_end: record.scheduled_end
      ? record.scheduled_end.toISOString()
      : null,
    due_at: record.due_at ? record.due_at.toISOString() : null,
    assigned_at: record.assigned_at.toISOString(),
    accepted_at: record.accepted_at ? record.accepted_at.toISOString() : null,
    started_at: record.started_at ? record.started_at.toISOString() : null,
    completed_at: record.completed_at
      ? record.completed_at.toISOString()
      : null,
    closed_at: record.closed_at ? record.closed_at.toISOString() : null,
    closure_reason: record.closure_reason,
    notes: record.notes,
    outcome_summary: record.outcome_summary,
    row_version: record.row_version,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  };
}

function toAssignmentItem(record: AssignmentRecord): AssignmentItemDto {
  return AssignmentItemDto.create(toAssignmentFields(record));
}

function toAssignmentEventItem(
  record: AssignmentEventRecord,
): AssignmentEventItemDto {
  const actorName = record.users
    ? (record.users.profiles?.display_name ?? record.users.user_name)
    : null;

  return AssignmentEventItemDto.create({
    event_id: record.event_id.toString(),
    assignment_id: record.assignment_id.toString(),
    event_type: record.event_type,
    from_status: record.from_status,
    to_status: record.to_status,
    from_staff_id:
      record.from_staff_id !== null ? record.from_staff_id.toString() : null,
    to_staff_id:
      record.to_staff_id !== null ? record.to_staff_id.toString() : null,
    actor_user_id:
      record.actor_user_id !== null ? record.actor_user_id.toString() : null,
    actor_name: actorName,
    note: record.note,
    occurred_at: record.occurred_at.toISOString(),
  } satisfies AssignmentEventItemDto);
}

function toAssignmentSummary(
  record: AssignmentSummaryRecord,
): StaffAssignmentSummary {
  return {
    assignmentId: record.assignment_id,
    concernCode: record.concern_code,
    workStatus: record.work_status,
    priority: record.priority,
    staffId: record.staff_id,
    assignedByModId: record.assigned_by_mod_id,
    scheduledStart: record.scheduled_start,
    scheduledEnd: record.scheduled_end,
    dueAt: record.due_at,
    rowVersion: record.row_version,
  };
}
