import { vi } from 'vitest';
import { DashboardController } from '../dashboard.controller.js';
import type { DashboardService } from '../dashboard.service.js';
import type {
  LandlordRevenueReportQueryDto,
  PropertiesByCityReportQueryDto,
  StaffPerformanceReportQueryDto,
} from '../dto/dashboard.dto.js';

describe('DashboardController', () => {
  it('delegates dashboard stats and all 3 report queries to DashboardService', async () => {
    const getDashboardStats = vi
      .fn()
      .mockResolvedValue({ timezone: 'Africa/Cairo' });
    const getPropertiesByCityReport = vi.fn().mockResolvedValue({ items: [] });
    const getStaffPerformanceReport = vi.fn().mockResolvedValue({ items: [] });
    const getLandlordRevenueReport = vi.fn().mockResolvedValue({ items: [] });

    const service = {
      getDashboardStats,
      getPropertiesByCityReport,
      getStaffPerformanceReport,
      getLandlordRevenueReport,
    } as unknown as DashboardService;

    const controller = new DashboardController(service);

    const cityQuery = {
      sort_by: 'apartments_count',
      sort_dir: 'desc',
      limit: 20,
    } as PropertiesByCityReportQueryDto;
    const staffQuery = {
      sort_by: 'completed_count',
      sort_dir: 'desc',
      limit: 20,
    } as StaffPerformanceReportQueryDto;
    const landlordQuery = {
      sort_by: 'active_monthly_rent',
      sort_dir: 'desc',
      limit: 20,
    } as LandlordRevenueReportQueryDto;

    await expect(controller.getDashboardStats()).resolves.toEqual({
      timezone: 'Africa/Cairo',
    });
    await expect(
      controller.getPropertiesByCityReport(cityQuery),
    ).resolves.toEqual({ items: [] });
    await expect(
      controller.getStaffPerformanceReport(staffQuery),
    ).resolves.toEqual({ items: [] });
    await expect(
      controller.getLandlordRevenueReport(landlordQuery),
    ).resolves.toEqual({ items: [] });

    expect(getDashboardStats).toHaveBeenCalledTimes(1);
    expect(getPropertiesByCityReport).toHaveBeenCalledWith(cityQuery);
    expect(getStaffPerformanceReport).toHaveBeenCalledWith(staffQuery);
    expect(getLandlordRevenueReport).toHaveBeenCalledWith(landlordQuery);
  });
});
