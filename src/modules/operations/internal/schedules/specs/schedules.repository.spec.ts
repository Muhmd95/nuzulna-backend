import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { SchedulesRepository } from '../schedules.repository.js';

describe('SchedulesRepository', () => {
  function createSut() {
    const prismaMock = {
      v_moderator_staff_directory: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
      },
      staff_assignments: {
        groupBy: vi.fn(),
        findMany: vi.fn(),
      },
    };
    const repository = new SchedulesRepository(
      prismaMock as unknown as PrismaService,
    );
    return { repository, prismaMock };
  }

  it('enriches staff directory items with window availability conflict counts', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.v_moderator_staff_directory.findMany.mockResolvedValue([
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
        completed_today_count: 0,
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
      {
        staff_id: 22n,
        user_name: 'omar_t',
        email: 'omar@nuzulna.test',
        phone_number: null,
        display_name: 'Omar Tarek',
        profile_picture_url: null,
        job_title: 'Field Inspector',
        staff_type: 'field',
        working_hours: 40,
        staff_status: 'active',
        account_status: 'active',
        active_assignments_count: 2,
        in_progress_count: 1,
        completed_today_count: 1,
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
    ]);
    prismaMock.staff_assignments.groupBy.mockResolvedValue([
      { staff_id: 22n, _count: { assignment_id: 1 } },
    ]);

    const result = await repository.findStaffDirectory({
      status: 'active',
      staffType: 'field',
      availableStart: new Date('2026-12-11T10:00:00.000Z'),
      availableEnd: new Date('2026-12-11T11:00:00.000Z'),
      limit: 20,
    });

    expect(result.items[0]?.is_available_in_window).toBe(true);
    expect(result.items[0]?.conflicting_slots_count).toBe(0);
    expect(result.items[1]?.is_available_in_window).toBe(false);
    expect(result.items[1]?.conflicting_slots_count).toBe(1);
  });

  it('applies paired keyset cursor without an anchor findUnique query', async () => {
    const { repository, prismaMock } = createSut();
    const afterCreatedAt = new Date('2026-12-01T10:00:00.000Z');
    prismaMock.v_moderator_staff_directory.findMany.mockResolvedValue([]);

    await repository.findStaffDirectory({
      status: 'active',
      afterCreatedAt,
      afterStaffId: 18n,
      limit: 20,
    });

    expect(
      prismaMock.v_moderator_staff_directory.findUnique,
    ).not.toHaveBeenCalled();
    expect(
      prismaMock.v_moderator_staff_directory.findMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ created_at: 'desc' }, { staff_id: 'desc' }],
        where: {
          AND: expect.arrayContaining([
            {
              OR: [
                { created_at: { lt: afterCreatedAt } },
                { created_at: afterCreatedAt, staff_id: { lt: 18n } },
              ],
            },
          ]),
        },
      }),
    );
  });

  it('throws STAFF_NOT_FOUND when schedule target does not exist', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.v_moderator_staff_directory.findUnique.mockResolvedValue(null);

    await expect(
      repository.findStaffSchedule(
        999n,
        new Date('2026-12-11T00:00:00.000Z'),
        new Date('2026-12-12T00:00:00.000Z'),
      ),
    ).rejects.toMatchObject({
      code: 'STAFF_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });
});
