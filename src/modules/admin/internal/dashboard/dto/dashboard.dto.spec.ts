import {
  LandlordRevenueReportQuerySchema,
  PropertiesByCityReportQuerySchema,
  StaffPerformanceReportQuerySchema,
} from './dashboard.dto.js';

describe('dashboard.dto', () => {
  it('validates PropertiesByCityReportQuerySchema defaults, sorting, and limit bounds (1..50)', () => {
    expect(PropertiesByCityReportQuerySchema.parse({})).toEqual({
      sort_by: 'apartments_count',
      sort_dir: 'desc',
      limit: 20,
    });
    expect(
      PropertiesByCityReportQuerySchema.parse({
        sort_by: 'avg_rent',
        sort_dir: 'asc',
        limit: '50',
      }),
    ).toEqual({
      sort_by: 'avg_rent',
      sort_dir: 'asc',
      limit: 50,
    });
    expect(
      PropertiesByCityReportQuerySchema.safeParse({ limit: '51' }).success,
    ).toBe(false);
    expect(
      PropertiesByCityReportQuerySchema.safeParse({ sort_by: 'invalid_col' })
        .success,
    ).toBe(false);
  });

  it('validates StaffPerformanceReportQuerySchema and LandlordRevenueReportQuerySchema', () => {
    expect(StaffPerformanceReportQuerySchema.parse({})).toEqual({
      sort_by: 'completed_count',
      sort_dir: 'desc',
      limit: 20,
    });
    expect(
      StaffPerformanceReportQuerySchema.parse({
        staff_type: 'field',
        sort_by: 'completion_rate',
        sort_dir: 'asc',
        limit: '10',
      }),
    ).toEqual({
      staff_type: 'field',
      sort_by: 'completion_rate',
      sort_dir: 'asc',
      limit: 10,
    });
    expect(
      StaffPerformanceReportQuerySchema.safeParse({ staff_type: 'unknown' })
        .success,
    ).toBe(false);

    expect(LandlordRevenueReportQuerySchema.parse({})).toEqual({
      sort_by: 'active_monthly_rent',
      sort_dir: 'desc',
      limit: 20,
    });
    expect(
      LandlordRevenueReportQuerySchema.parse({
        owner_type: 'agency',
        sort_by: 'avg_apartment_rating',
        sort_dir: 'desc',
        limit: '25',
      }),
    ).toEqual({
      owner_type: 'agency',
      sort_by: 'avg_apartment_rating',
      sort_dir: 'desc',
      limit: 25,
    });
  });
});
