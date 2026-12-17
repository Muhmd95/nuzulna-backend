import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import {
  AdminDashboardStatsResponseDto,
  type LandlordRevenueReportQueryDto,
  LandlordRevenueReportResponseDto,
  type PropertiesByCityReportQueryDto,
  PropertiesByCityReportResponseDto,
  type StaffPerformanceReportQueryDto,
  StaffPerformanceReportResponseDto,
} from './dto/dashboard.dto.js';
import { DashboardRepository } from './dashboard.repository.js';
import type { DashboardStatsSnapshotRecord } from './dashboard.types.js';

@Injectable()
export class DashboardService {
  constructor(
    @Inject(DashboardRepository)
    private readonly repository: DashboardRepository,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async getDashboardStats(): Promise<AdminDashboardStatsResponseDto> {
    const snapshot = await this.repository.getDashboardStatsSnapshot();

    this.logger.log(
      { usersTotal: snapshot.kpis.users_total },
      'Fetched admin dashboard stats',
    );

    return toDashboardStatsResponse(snapshot, 'Africa/Cairo');
  }

  async getPropertiesByCityReport(
    query: PropertiesByCityReportQueryDto,
  ): Promise<PropertiesByCityReportResponseDto> {
    const rows = await this.repository.getPropertiesByCityReport({
      sortBy: query.sort_by,
      sortDir: query.sort_dir,
      limit: query.limit,
    });

    this.logger.log(
      { sortBy: query.sort_by, sortDir: query.sort_dir, rowCount: rows.length },
      'Generated properties-by-city admin report',
    );

    return PropertiesByCityReportResponseDto.create({
      generated_at: new Date().toISOString(),
      items: rows.map((row) => ({ ...row })),
    } satisfies PropertiesByCityReportResponseDto);
  }

  async getStaffPerformanceReport(
    query: StaffPerformanceReportQueryDto,
  ): Promise<StaffPerformanceReportResponseDto> {
    const rows = await this.repository.getStaffPerformanceReport({
      ...(query.staff_type !== undefined
        ? { staffType: query.staff_type }
        : {}),
      sortBy: query.sort_by,
      sortDir: query.sort_dir,
      limit: query.limit,
    });

    this.logger.log(
      {
        staffType: query.staff_type,
        sortBy: query.sort_by,
        sortDir: query.sort_dir,
        rowCount: rows.length,
      },
      'Generated staff-performance admin report',
    );

    return StaffPerformanceReportResponseDto.create({
      generated_at: new Date().toISOString(),
      items: rows.map((row) => ({ ...row })),
    } satisfies StaffPerformanceReportResponseDto);
  }

  async getLandlordRevenueReport(
    query: LandlordRevenueReportQueryDto,
  ): Promise<LandlordRevenueReportResponseDto> {
    const rows = await this.repository.getLandlordRevenueReport({
      ...(query.owner_type !== undefined
        ? { ownerType: query.owner_type }
        : {}),
      sortBy: query.sort_by,
      sortDir: query.sort_dir,
      limit: query.limit,
    });

    this.logger.log(
      {
        ownerType: query.owner_type,
        sortBy: query.sort_by,
        sortDir: query.sort_dir,
        rowCount: rows.length,
      },
      'Generated landlord-revenue admin report',
    );

    return LandlordRevenueReportResponseDto.create({
      generated_at: new Date().toISOString(),
      items: rows.map((row) => ({ ...row })),
    } satisfies LandlordRevenueReportResponseDto);
  }
}

function toDashboardStatsResponse(
  snapshot: DashboardStatsSnapshotRecord,
  timezone: string,
): AdminDashboardStatsResponseDto {
  const { kpis } = snapshot;

  return AdminDashboardStatsResponseDto.create({
    generated_at: kpis.generated_at.toISOString(),
    timezone,
    users: {
      total: kpis.users_total,
      by_role: {
        standard: kpis.users_standard,
        landlord: kpis.users_landlord,
        staff: kpis.users_staff,
        moderator: kpis.users_moderator,
        admin: kpis.users_admin,
      },
      new_last_7_days: kpis.users_new_last_7_days,
      landlords_new_last_7_days: kpis.landlords_new_last_7_days,
      locked: kpis.users_locked,
      signups_by_day: snapshot.signupsByDay.map((row) => ({
        date: row.signup_date,
        count: row.signup_count,
      })),
    },
    verification_requests: {
      total: kpis.verifications_total,
      by_status: {
        pending: kpis.verifications_pending,
        assigned: kpis.verifications_assigned,
        completed: kpis.verifications_completed,
        cancelled: kpis.verifications_cancelled,
      },
    },
    listings: {
      total: kpis.listings_total,
      by_status: {
        published: kpis.listings_published,
        paused: kpis.listings_paused,
        archived: kpis.listings_archived,
      },
      rent_stats: {
        min: kpis.listings_rent_min,
        max: kpis.listings_rent_max,
        avg: kpis.listings_rent_avg,
      },
    },
    apartments: {
      total: kpis.apartments_total,
      new_last_7_days: kpis.apartments_new_last_7_days,
      rating_stats: {
        rated_count: kpis.apartments_rated_count,
        avg: kpis.apartments_rating_avg,
        min: kpis.apartments_rating_min,
        max: kpis.apartments_rating_max,
      },
    },
    rentals: {
      active_contracts: kpis.contracts_active,
      ending_this_month: kpis.contracts_ending_this_month,
      rent_due_this_month: kpis.rent_due_this_month,
      contract_rent_stats: {
        min: kpis.contracts_rent_min,
        max: kpis.contracts_rent_max,
        avg: kpis.contracts_rent_avg,
      },
    },
    reviews: {
      property: {
        total: kpis.property_reviews_total,
        avg_rating: kpis.property_reviews_avg_rating,
        min_rating: kpis.property_reviews_min_rating,
        max_rating: kpis.property_reviews_max_rating,
      },
      person: {
        total: kpis.person_reviews_total,
        avg_rating: kpis.person_reviews_avg_rating,
        min_rating: kpis.person_reviews_min_rating,
        max_rating: kpis.person_reviews_max_rating,
      },
    },
    assignments: {
      total: kpis.assignments_total,
      completed: kpis.assignments_completed,
      by_status: {
        assigned: kpis.assignments_assigned,
        accepted: kpis.assignments_accepted,
        in_progress: kpis.assignments_in_progress,
        completed: kpis.assignments_completed,
        declined: kpis.assignments_declined,
        no_show: kpis.assignments_no_show,
        cancelled: kpis.assignments_cancelled,
      },
    },
    top_rated: {
      apartments: snapshot.topApartments
        .filter((apt) => apt.rating !== null)
        .map((apt) => ({
          apartment_id: apt.id.toString(),
          neighborhood: apt.neighborhood,
          city: apt.city,
          rating: Number(apt.rating),
        })),
      tenants: snapshot.topTenants
        .filter((tenant) => tenant.rating_value !== null)
        .map((tenant) => ({
          user_id: tenant.user_id.toString(),
          display_name: tenant.display_name,
          location: tenant.location,
          rating_value: Number(tenant.rating_value),
        })),
    },
    previews: {
      newest_members: snapshot.newestMembers.map((member) => ({
        user_id: member.user_id.toString(),
        user_name: member.user_name,
        role_type: member.role_type,
        created_at: member.created_at.toISOString(),
      })),
      oldest_pending_verifications: snapshot.oldestPendingVerifications.map(
        (req) => ({
          request_id: req.id.toString(),
          apartment_id: req.apartment_id.toString(),
          created_at: req.created_at.toISOString(),
        }),
      ),
      locked_users: snapshot.lockedUsers
        .filter((locked) => locked.locked_until !== null)
        .map((locked) => ({
          user_id: locked.user_id.toString(),
          user_name: locked.users.user_name,
          role_type: locked.users.role_type,
          locked_until: (locked.locked_until as Date).toISOString(),
        })),
    },
  } satisfies AdminDashboardStatsResponseDto);
}
