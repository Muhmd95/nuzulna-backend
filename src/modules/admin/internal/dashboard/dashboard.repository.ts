import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import {
  user_role_type,
  verification_request_status,
} from '../../../../generated/prisma/enums.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  DashboardKpisRecord,
  DashboardStatsSnapshotRecord,
  LandlordRevenueReportInput,
  LandlordRevenueRowRecord,
  PropertiesByCityReportInput,
  PropertiesByCityRowRecord,
  SignupByDayRecord,
  StaffPerformanceReportInput,
  StaffPerformanceRowRecord,
} from './dashboard.types.js';

const TOP_APARTMENT_SELECT = {
  id: true,
  neighborhood: true,
  city: true,
  rating: true,
} satisfies Prisma.apartmentsSelect;

const TOP_TENANT_SELECT = {
  user_id: true,
  display_name: true,
  location: true,
  rating_value: true,
} satisfies Prisma.profilesSelect;

const NEWEST_MEMBER_SELECT = {
  user_id: true,
  user_name: true,
  role_type: true,
  created_at: true,
} satisfies Prisma.usersSelect;

const OLDEST_PENDING_VERIFICATION_SELECT = {
  id: true,
  apartment_id: true,
  created_at: true,
} satisfies Prisma.verification_requestsSelect;

const LOCKED_USER_SELECT = {
  user_id: true,
  locked_until: true,
  users: {
    select: {
      user_name: true,
      role_type: true,
    },
  },
} satisfies Prisma.user_credentialsSelect;

@Injectable()
export class DashboardRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async getDashboardStatsSnapshot(): Promise<DashboardStatsSnapshotRecord> {
    const now = new Date();
    const [
      kpiRows,
      signupsByDay,
      topApartments,
      topTenants,
      newestMembers,
      oldestPendingVerifications,
      lockedUsers,
    ] = await Promise.all([
      this.prisma.$queryRaw<readonly DashboardKpisRecord[]>`
        SELECT * FROM v_admin_dashboard_kpis
      `,
      this.prisma.$queryRaw<readonly SignupByDayRecord[]>`
        SELECT signup_date, signup_count
        FROM v_admin_signups_by_day
      `,
      this.prisma.apartments.findMany({
        where: { rating: { not: null } },
        orderBy: [{ rating: 'desc' }, { id: 'desc' }],
        take: 3,
        select: TOP_APARTMENT_SELECT,
      }),
      this.prisma.profiles.findMany({
        where: {
          rating_value: { not: null },
          users: { role_type: user_role_type.standard },
        },
        orderBy: [{ rating_value: 'desc' }, { user_id: 'desc' }],
        take: 3,
        select: TOP_TENANT_SELECT,
      }),
      this.prisma.users.findMany({
        orderBy: [{ created_at: 'desc' }, { user_id: 'desc' }],
        take: 4,
        select: NEWEST_MEMBER_SELECT,
      }),
      this.prisma.verification_requests.findMany({
        where: { status: verification_request_status.pending },
        orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        take: 4,
        select: OLDEST_PENDING_VERIFICATION_SELECT,
      }),
      this.prisma.user_credentials.findMany({
        where: { locked_until: { gt: now } },
        orderBy: [{ locked_until: 'desc' }, { user_id: 'desc' }],
        take: 3,
        select: LOCKED_USER_SELECT,
      }),
    ]);

    const kpis = kpiRows[0];
    if (!kpis) {
      throw DomainError.internal(
        'DASHBOARD_KPIS_EMPTY',
        'Dashboard KPIs view returned no rows.',
      );
    }

    return {
      kpis,
      signupsByDay,
      topApartments,
      topTenants,
      newestMembers,
      oldestPendingVerifications,
      lockedUsers,
    };
  }

  async getPropertiesByCityReport(
    input: PropertiesByCityReportInput,
  ): Promise<readonly PropertiesByCityRowRecord[]> {
    return this.prisma.$queryRaw<readonly PropertiesByCityRowRecord[]>`
      SELECT
        city,
        neighborhood,
        apartments_count,
        published_listings_count,
        active_contracts_count,
        min_rent,
        avg_rent,
        max_rent,
        avg_rating
      FROM admin_report_properties_by_city(
        ${input.sortBy}::text,
        ${input.sortDir}::text,
        ${input.limit}::int
      )
    `;
  }

  async getStaffPerformanceReport(
    input: StaffPerformanceReportInput,
  ): Promise<readonly StaffPerformanceRowRecord[]> {
    return this.prisma.$queryRaw<readonly StaffPerformanceRowRecord[]>`
      SELECT
        staff_id,
        user_name,
        display_name,
        job_title,
        staff_type,
        staff_status,
        total_assignments,
        active_count,
        completed_count,
        declined_count,
        no_show_count,
        cancelled_count,
        completion_rate
      FROM admin_report_staff_performance(
        ${input.staffType ?? null}::text,
        ${input.sortBy}::text,
        ${input.sortDir}::text,
        ${input.limit}::int
      )
    `;
  }

  async getLandlordRevenueReport(
    input: LandlordRevenueReportInput,
  ): Promise<readonly LandlordRevenueRowRecord[]> {
    return this.prisma.$queryRaw<readonly LandlordRevenueRowRecord[]>`
      SELECT
        landlord_id,
        user_name,
        business_name,
        owner_type,
        apartments_count,
        published_listings_count,
        active_contracts_count,
        completed_contracts_count,
        active_monthly_rent,
        avg_contract_rent,
        avg_apartment_rating
      FROM admin_report_landlord_revenue(
        ${input.ownerType ?? null}::text,
        ${input.sortBy}::text,
        ${input.sortDir}::text,
        ${input.limit}::int
      )
    `;
  }
}
