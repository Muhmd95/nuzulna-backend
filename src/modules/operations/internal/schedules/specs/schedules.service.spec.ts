import type { Logger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import { SchedulesRepository } from '../schedules.repository.js';
import { SchedulesService } from '../schedules.service.js';

const STAFF_ACTOR: AuthenticatedUser = {
  userId: '18',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'staff',
  roles: ['staff'],
};

describe('SchedulesService', () => {
  function createSut() {
    const repositoryMock = {
      findStaffDirectory: vi.fn(),
      findStaffSchedule: vi.fn(),
    };
    const loggerMock = { log: vi.fn(), debug: vi.fn(), warn: vi.fn() };
    const service = new SchedulesService(
      repositoryMock as unknown as SchedulesRepository,
      loggerMock as unknown as Logger,
    );
    return { service, repositoryMock };
  }

  it('auto-maps concern_code to field or office staff_type when listing staff', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findStaffDirectory.mockResolvedValue({
      items: [
        {
          staff_id: 18n,
          user_name: 'karim_h',
          email: 'karim@nuzulna.test',
          phone_number: null,
          display_name: 'Karim Hassan',
          profile_picture_url: null,
          job_title: 'Field Inspector',
          staff_type: 'field',
          working_hours: 40,
          staff_status: 'active',
          account_status: 'active',
          active_assignments_count: 1,
          in_progress_count: 0,
          completed_today_count: 2,
          created_at: new Date('2026-12-01T10:00:00.000Z'),
        },
      ],
      hasMore: false,
    });

    const result = await service.listStaff({
      status: 'active',
      concern_code: 'verification',
      limit: 20,
    });

    expect(repositoryMock.findStaffDirectory).toHaveBeenCalledWith({
      status: 'active',
      staffType: 'field',
      limit: 20,
    });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.staff_id).toBe('18');
  });

  it('rejects conflicting staff_type and concern_code filters with STAFF_TYPE_MISMATCH', async () => {
    const { service, repositoryMock } = createSut();

    await expect(
      service.listStaff({
        status: 'active',
        concern_code: 'verification',
        staff_type: 'office',
        limit: 20,
      }),
    ).rejects.toMatchObject({
      code: 'STAFF_TYPE_MISMATCH',
      category: 'VALIDATION',
    });
    expect(repositoryMock.findStaffDirectory).not.toHaveBeenCalled();
  });

  it('delegates getMySchedule to findStaffSchedule using the authenticated staff userId', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findStaffSchedule.mockResolvedValue({
      staff: {
        staff_id: 18n,
        display_name: 'Karim Hassan',
        user_name: 'karim_h',
        staff_type: 'field',
        working_hours: 40,
        staff_status: 'active',
      },
      slots: [],
    });

    const result = await service.getMySchedule(STAFF_ACTOR, {
      from: '2026-12-11T00:00:00.000Z',
      to: '2026-12-12T00:00:00.000Z',
    });

    expect(repositoryMock.findStaffSchedule).toHaveBeenCalledWith(
      18n,
      new Date('2026-12-11T00:00:00.000Z'),
      new Date('2026-12-12T00:00:00.000Z'),
    );
    expect(result.staff.staff_id).toBe('18');
  });
});
