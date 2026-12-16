import { describe, expect, it } from 'vitest';
import {
  assignment_work_status,
  concern_type,
  staff_type,
} from '../../../../../generated/prisma/enums.js';
import {
  canCancelFromStatus,
  canStaffTransition,
  requiredStaffTypeForConcern,
} from '../domain/assignment-rules.js';

describe('assignment-rules', () => {
  it('maps each concern type to field or office staff specialization', () => {
    expect(requiredStaffTypeForConcern(concern_type.verification)).toBe(
      staff_type.field,
    );
    expect(requiredStaffTypeForConcern(concern_type.viewing)).toBe(
      staff_type.field,
    );
    expect(requiredStaffTypeForConcern(concern_type.maintenance)).toBe(
      staff_type.field,
    );
    expect(requiredStaffTypeForConcern(concern_type.application)).toBe(
      staff_type.office,
    );
    expect(requiredStaffTypeForConcern(concern_type.extension)).toBe(
      staff_type.office,
    );
    expect(requiredStaffTypeForConcern(concern_type.conversation)).toBe(
      staff_type.office,
    );
  });

  it('enforces valid staff lifecycle transitions and blocks terminal states', () => {
    expect(canStaffTransition(assignment_work_status.assigned, 'accept')).toBe(
      true,
    );
    expect(canStaffTransition(assignment_work_status.assigned, 'decline')).toBe(
      true,
    );
    expect(canStaffTransition(assignment_work_status.assigned, 'start')).toBe(
      false,
    );
    expect(canStaffTransition(assignment_work_status.accepted, 'start')).toBe(
      true,
    );
    expect(canStaffTransition(assignment_work_status.accepted, 'no_show')).toBe(
      true,
    );
    expect(
      canStaffTransition(assignment_work_status.in_progress, 'complete'),
    ).toBe(true);
    expect(
      canStaffTransition(assignment_work_status.completed, 'no_show'),
    ).toBe(false);
    expect(canStaffTransition(assignment_work_status.cancelled, 'accept')).toBe(
      false,
    );
  });

  it('allows cancel only for valid non-terminal states', () => {
    expect(canCancelFromStatus(assignment_work_status.assigned)).toBe(true);
    expect(canCancelFromStatus(assignment_work_status.in_progress)).toBe(true);
    expect(canCancelFromStatus(assignment_work_status.completed)).toBe(false);
    expect(canCancelFromStatus(assignment_work_status.cancelled)).toBe(false);
  });
});
