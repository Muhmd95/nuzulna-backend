import { vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { DashboardRepository } from '../dashboard.repository.js';

describe('DashboardRepository', () => {
  it('queries KPIs view, signups_by_day view, top_rated, and previews in parallel', async () => {
    const kpiRow = {
      generated_at: new Date('2026-12-17T12:00:00.000Z'),
      users_total: 1,
    };
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([kpiRow])
      .mockResolvedValueOnce([{ signup_date: '2026-12-17', signup_count: 1 }]);
    const aptFindMany = vi.fn().mockResolvedValue([]);
    const profileFindMany = vi.fn().mockResolvedValue([]);
    const userFindMany = vi.fn().mockResolvedValue([]);
    const verificationFindMany = vi.fn().mockResolvedValue([]);
    const credentialFindMany = vi.fn().mockResolvedValue([]);

    const prisma = {
      $queryRaw: queryRaw,
      apartments: { findMany: aptFindMany },
      profiles: { findMany: profileFindMany },
      users: { findMany: userFindMany },
      verification_requests: { findMany: verificationFindMany },
      user_credentials: { findMany: credentialFindMany },
    } as unknown as PrismaService;

    const repo = new DashboardRepository(prisma);
    const snapshot = await repo.getDashboardStatsSnapshot();

    expect(snapshot.kpis).toEqual(kpiRow);
    expect(snapshot.signupsByDay).toEqual([
      { signup_date: '2026-12-17', signup_count: 1 },
    ]);
    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(aptFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 3 }),
    );
    expect(verificationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        take: 4,
      }),
    );
  });

  it('calls the 3 report SQL functions via $queryRaw', async () => {
    const queryRaw = vi.fn().mockResolvedValue([]);
    const prisma = {
      $queryRaw: queryRaw,
    } as unknown as PrismaService;

    const repo = new DashboardRepository(prisma);
    await repo.getPropertiesByCityReport({
      sortBy: 'apartments_count',
      sortDir: 'desc',
      limit: 20,
    });
    await repo.getStaffPerformanceReport({
      staffType: 'field',
      sortBy: 'completed_count',
      sortDir: 'desc',
      limit: 10,
    });
    await repo.getLandlordRevenueReport({
      ownerType: 'agency',
      sortBy: 'active_monthly_rent',
      sortDir: 'desc',
      limit: 15,
    });

    expect(queryRaw).toHaveBeenCalledTimes(3);
  });
});
