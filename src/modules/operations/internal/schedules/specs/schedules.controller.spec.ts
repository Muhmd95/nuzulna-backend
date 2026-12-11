import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type {
  GetOperationsStaffByIdQueryDto,
  GetStaffScheduleQueryDto,
  ListOperationsStaffQueryDto,
} from '../dto/schedules.dto.js';
import { SchedulesController } from '../schedules.controller.js';
import type { SchedulesService } from '../schedules.service.js';

const MOD_ACTOR: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'moderator',
  roles: ['moderator'],
};

describe('SchedulesController', () => {
  function createSut() {
    const serviceMock = {
      listStaff: vi.fn(),
      getStaffById: vi.fn(),
      getStaffSchedule: vi.fn(),
      getMySchedule: vi.fn(),
    };
    const controller = new SchedulesController(
      serviceMock as unknown as SchedulesService,
    );
    return { controller, serviceMock };
  }

  it('delegates listStaff and getStaffSchedule to SchedulesService', async () => {
    const { controller, serviceMock } = createSut();
    const listQuery = {
      status: 'active',
      limit: 20,
    } as ListOperationsStaffQueryDto;
    const scheduleQuery = {
      from: '2026-12-11T00:00:00.000Z',
      to: '2026-12-12T00:00:00.000Z',
    } as GetStaffScheduleQueryDto;

    await controller.listStaff(listQuery);
    await controller.getStaffById(
      { staffId: '18' },
      {} as GetOperationsStaffByIdQueryDto,
    );
    await controller.getStaffSchedule(
      MOD_ACTOR,
      { staffId: '18' },
      scheduleQuery,
    );
    await controller.getMySchedule(MOD_ACTOR, scheduleQuery);

    expect(serviceMock.listStaff).toHaveBeenCalledWith(listQuery);
    expect(serviceMock.getStaffById).toHaveBeenCalledWith('18', {});
    expect(serviceMock.getStaffSchedule).toHaveBeenCalledWith(
      MOD_ACTOR,
      '18',
      scheduleQuery,
    );
    expect(serviceMock.getMySchedule).toHaveBeenCalledWith(
      MOD_ACTOR,
      scheduleQuery,
    );
  });
});
