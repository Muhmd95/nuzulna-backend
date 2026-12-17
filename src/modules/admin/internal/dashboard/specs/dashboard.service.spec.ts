import type { Logger } from 'nestjs-pino';
import { vi } from 'vitest';
import { Prisma } from '../../../../../generated/prisma/client.js';
import type { DashboardRepository } from '../dashboard.repository.js';
import { DashboardService } from '../dashboard.service.js';
import type {
  LandlordRevenueReportQueryDto,
  PropertiesByCityReportQueryDto,
  StaffPerformanceReportQueryDto,
} from '../dto/dashboard.dto.js';

describe('DashboardService', () => {
  it('maps DashboardStatsSnapshotRecord to AdminDashboardStatsResponseDto and logs metadata', async () => {
    const getDashboardStatsSnapshot = vi.fn().mockResolvedValue({
      kpis: {
        generated_at: new Date('2026-12-17T12:00:00.000Z'),
        users_total: 10,
        users_standard: 5,
        users_landlord: 2,
        users_staff: 1,
        users_moderator: 1,
        users_admin: 1,
        users_new_last_7_days: 3,
        landlords_new_last_7_days: 1,
        users_locked: 1,
        verifications_total: 4,
        verifications_pending: 1,
        verifications_assigned: 1,
        verifications_completed: 2,
        verifications_cancelled: 0,
        listings_total: 5,
        listings_published: 3,
        listings_paused: 1,
        listings_archived: 1,
        listings_rent_min: 3000,
        listings_rent_max: 8000,
        listings_rent_avg: 5500,
        apartments_total: 4,
        apartments_new_last_7_days: 2,
        apartments_rated_count: 2,
        apartments_rating_avg: 4.5,
        apartments_rating_min: 4.0,
        apartments_rating_max: 5.0,
        contracts_active: 2,
        contracts_ending_this_month: 1,
        rent_due_this_month: 11000,
        contracts_rent_min: 4500,
        contracts_rent_max: 6500,
        contracts_rent_avg: 5500,
        property_reviews_total: 2,
        property_reviews_avg_rating: 4.5,
        property_reviews_min_rating: 4.0,
        property_reviews_max_rating: 5.0,
        person_reviews_total: 1,
        person_reviews_avg_rating: 4.8,
        person_reviews_min_rating: 4.8,
        person_reviews_max_rating: 4.8,
        assignments_total: 6,
        assignments_assigned: 1,
        assignments_accepted: 0,
        assignments_in_progress: 1,
        assignments_completed: 3,
        assignments_declined: 1,
        assignments_no_show: 0,
        assignments_cancelled: 0,
      },
      signupsByDay: [{ signup_date: '2026-12-17', signup_count: 3 }],
      topApartments: [
        {
          id: 11n,
          neighborhood: 'Maadi',
          city: 'Cairo',
          rating: new Prisma.Decimal('4.90'),
        },
      ],
      topTenants: [
        {
          user_id: 22n,
          display_name: 'Omar Ali',
          location: 'Cairo',
          rating_value: new Prisma.Decimal('4.80'),
        },
      ],
      newestMembers: [
        {
          user_id: 30n,
          user_name: 'new_user',
          role_type: 'standard',
          created_at: new Date('2026-12-17T10:00:00.000Z'),
        },
      ],
      oldestPendingVerifications: [
        {
          id: 40n,
          apartment_id: 11n,
          created_at: new Date('2026-12-10T09:00:00.000Z'),
        },
      ],
      lockedUsers: [
        {
          user_id: 31n,
          locked_until: new Date('2026-12-17T15:00:00.000Z'),
          users: {
            user_name: 'locked_user',
            role_type: 'standard',
          },
        },
      ],
    });
    const repository = {
      getDashboardStatsSnapshot,
    } as unknown as DashboardRepository;
    const log = vi.fn();
    const logger = { log } as unknown as Logger;

    const service = new DashboardService(repository, logger);
    const result = await service.getDashboardStats();

    expect(result.timezone).toBe('Africa/Cairo');
    expect(result.users.total).toBe(10);
    expect(result.users.signups_by_day).toEqual([
      { date: '2026-12-17', count: 3 },
    ]);
    expect(result.rentals.rent_due_this_month).toBe(11000);
    expect(result.top_rated.apartments).toEqual([
      {
        apartment_id: '11',
        neighborhood: 'Maadi',
        city: 'Cairo',
        rating: 4.9,
      },
    ]);
    expect(result.top_rated.tenants).toEqual([
      {
        user_id: '22',
        display_name: 'Omar Ali',
        location: 'Cairo',
        rating_value: 4.8,
      },
    ]);
    expect(result.previews.oldest_pending_verifications).toEqual([
      {
        request_id: '40',
        apartment_id: '11',
        created_at: '2026-12-10T09:00:00.000Z',
      },
    ]);
    expect(log).toHaveBeenCalledWith(
      { usersTotal: 10 },
      'Fetched admin dashboard stats',
    );
  });

  it('forwards report parameters cleanly and returns validated report envelopes', async () => {
    const getPropertiesByCityReport = vi.fn().mockResolvedValue([
      {
        city: 'Cairo',
        neighborhood: 'Maadi',
        apartments_count: 3,
        published_listings_count: 2,
        active_contracts_count: 1,
        min_rent: 4000,
        avg_rent: 5000,
        max_rent: 6000,
        avg_rating: 4.5,
      },
    ]);
    const getStaffPerformanceReport = vi.fn().mockResolvedValue([]);
    const getLandlordRevenueReport = vi.fn().mockResolvedValue([]);
    const repository = {
      getPropertiesByCityReport,
      getStaffPerformanceReport,
      getLandlordRevenueReport,
    } as unknown as DashboardRepository;
    const logger = { log: vi.fn() } as unknown as Logger;

    const service = new DashboardService(repository, logger);

    const cityReport = await service.getPropertiesByCityReport({
      sort_by: 'avg_rent',
      sort_dir: 'asc',
      limit: 15,
    } as PropertiesByCityReportQueryDto);
    expect(cityReport.items).toHaveLength(1);
    expect(getPropertiesByCityReport).toHaveBeenCalledWith({
      sortBy: 'avg_rent',
      sortDir: 'asc',
      limit: 15,
    });

    await service.getStaffPerformanceReport({
      staff_type: 'field',
      sort_by: 'completion_rate',
      sort_dir: 'desc',
      limit: 10,
    } as StaffPerformanceReportQueryDto);
    expect(getStaffPerformanceReport).toHaveBeenCalledWith({
      staffType: 'field',
      sortBy: 'completion_rate',
      sortDir: 'desc',
      limit: 10,
    });

    await service.getLandlordRevenueReport({
      owner_type: 'agency',
      sort_by: 'active_monthly_rent',
      sort_dir: 'desc',
      limit: 20,
    } as LandlordRevenueReportQueryDto);
    expect(getLandlordRevenueReport).toHaveBeenCalledWith({
      ownerType: 'agency',
      sortBy: 'active_monthly_rent',
      sortDir: 'desc',
      limit: 20,
    });
  });
});
