import { parsePgRaiseMessage } from '../../../platform/database/prisma-error.mapper.js';
import { DomainError } from '../../../shared/errors/index.js';

/** Maps PostgreSQL `P0001` exceptions raised by `ops_create_staff_assignment(...)` to DomainError. */
export function throwIfOperationsPgRaiseError(error: unknown): void {
  const rawMessage = parsePgRaiseMessage(error);
  if (!rawMessage) {
    return;
  }

  const tokenMatch = /([A-Z_]+(?::[a-z0-9_]+)*)/.exec(rawMessage);
  const [code, arg1, arg2, arg3] = (tokenMatch?.[1] ?? rawMessage).split(':');

  switch (code) {
    case 'STAFF_NOT_FOUND':
      throw DomainError.notFound('STAFF_NOT_FOUND', 'Staff member not found.');
    case 'STAFF_INACTIVE':
      if (arg1) {
        throw DomainError.validation(
          'STAFF_INACTIVE',
          'Staff member must be active to receive assignments.',
          { staff_id: arg1 },
        );
      }
      return;
    case 'STAFF_TYPE_MISMATCH':
      if (arg1 && arg2 && arg3) {
        throw DomainError.validation(
          'STAFF_TYPE_MISMATCH',
          `${arg1} assignments require ${arg3} staff.`,
          {
            concern_code: arg1,
            staff_type: arg2,
            required_staff_type: arg3,
          },
        );
      }
      return;
    case 'STAFF_SCHEDULE_CONFLICT':
      if (arg1) {
        throw DomainError.conflict(
          'STAFF_SCHEDULE_CONFLICT',
          'Staff member already has an overlapping scheduled assignment.',
          { staff_id: arg1 },
        );
      }
      return;
    case 'INVALID_SCHEDULE_WINDOW':
      throw DomainError.validation(
        'INVALID_SCHEDULE_WINDOW',
        'scheduled_end must be after scheduled_start.',
      );
    case 'ASSIGNMENT_NOT_FOUND':
      throw DomainError.notFound(
        'ASSIGNMENT_NOT_FOUND',
        'Assignment not found.',
      );
    case 'ASSIGNMENT_VERSION_CONFLICT':
      throw DomainError.conflict(
        'ASSIGNMENT_VERSION_CONFLICT',
        'Assignment has been modified; refresh and retry.',
      );
    case 'INVALID_ASSIGNMENT_TRANSITION':
      if (arg1 && arg2) {
        throw DomainError.conflict(
          'INVALID_ASSIGNMENT_TRANSITION',
          `Cannot ${arg1} assignment in '${arg2}' status.`,
        );
      }
      return;
    default:
      return;
  }
}
