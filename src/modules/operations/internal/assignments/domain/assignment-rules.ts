import {
  assignment_event_type,
  assignment_work_status,
  concern_type,
  staff_type,
} from '../../../../../generated/prisma/enums.js';

/** Maps each operational concern to its required staff specialization. */
export const CONCERN_TO_STAFF_TYPE: Readonly<Record<concern_type, staff_type>> =
  {
    [concern_type.verification]: staff_type.field,
    [concern_type.viewing]: staff_type.field,
    [concern_type.maintenance]: staff_type.field,
    [concern_type.application]: staff_type.office,
    [concern_type.extension]: staff_type.office,
    [concern_type.conversation]: staff_type.office,
  };

export const ACTIVE_WORK_STATUSES: readonly assignment_work_status[] = [
  assignment_work_status.assigned,
  assignment_work_status.accepted,
  assignment_work_status.in_progress,
];

export const NEEDS_REASSIGN_STATUSES: readonly assignment_work_status[] = [
  assignment_work_status.declined,
  assignment_work_status.no_show,
];

export const REASSIGNABLE_STATUSES: readonly assignment_work_status[] = [
  assignment_work_status.assigned,
  assignment_work_status.accepted,
  assignment_work_status.in_progress,
  assignment_work_status.declined,
  assignment_work_status.no_show,
];

export const CANCELLABLE_STATUSES: readonly assignment_work_status[] = [
  assignment_work_status.assigned,
  assignment_work_status.accepted,
  assignment_work_status.in_progress,
  assignment_work_status.declined,
  assignment_work_status.no_show,
];

export const FACADE_COMPLETABLE_STATUSES: readonly assignment_work_status[] =
  ACTIVE_WORK_STATUSES;

export type StaffTransitionAction =
  'accept' | 'decline' | 'start' | 'complete' | 'no_show';

export interface StaffTransitionRule {
  readonly from: readonly assignment_work_status[];
  readonly to: assignment_work_status;
  readonly eventType: assignment_event_type;
}

export const STAFF_TRANSITION_RULES: Readonly<
  Record<StaffTransitionAction, StaffTransitionRule>
> = {
  accept: {
    from: [assignment_work_status.assigned],
    to: assignment_work_status.accepted,
    eventType: assignment_event_type.accepted,
  },
  decline: {
    from: [assignment_work_status.assigned],
    to: assignment_work_status.declined,
    eventType: assignment_event_type.declined,
  },
  start: {
    from: [assignment_work_status.accepted],
    to: assignment_work_status.in_progress,
    eventType: assignment_event_type.started,
  },
  complete: {
    from: [assignment_work_status.in_progress],
    to: assignment_work_status.completed,
    eventType: assignment_event_type.completed,
  },
  no_show: {
    from: [assignment_work_status.accepted, assignment_work_status.in_progress],
    to: assignment_work_status.no_show,
    eventType: assignment_event_type.no_show,
  },
};

/** Returns the required staff specialization for a given concern code. */
export function requiredStaffTypeForConcern(
  concernCode: concern_type,
): staff_type {
  return CONCERN_TO_STAFF_TYPE[concernCode];
}

/** Returns whether an assigned staff member can execute the requested lifecycle action. */
export function canStaffTransition(
  currentStatus: assignment_work_status,
  action: StaffTransitionAction,
): boolean {
  return STAFF_TRANSITION_RULES[action].from.includes(currentStatus);
}

/** Returns whether a moderator can reassign an assignment in its current status. */
export function canReassignFromStatus(
  currentStatus: assignment_work_status,
): boolean {
  return REASSIGNABLE_STATUSES.includes(currentStatus);
}

/** Returns whether a moderator can cancel an assignment in its current status. */
export function canCancelFromStatus(
  currentStatus: assignment_work_status,
): boolean {
  return CANCELLABLE_STATUSES.includes(currentStatus);
}

/** Returns whether a facade caller can complete an assignment in its current status. */
export function canCompleteFromFacadeStatus(
  currentStatus: assignment_work_status,
): boolean {
  return FACADE_COMPLETABLE_STATUSES.includes(currentStatus);
}
