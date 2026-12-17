import {
  firstRow,
  inRollbackTransaction,
  unique,
  uniqueNationalId,
} from './support/db.js';

interface KpisRow {
  readonly users_total: number;
  readonly users_standard: number;
  readonly users_landlord: number;
  readonly users_staff: number;
  readonly users_locked: number;
  readonly verifications_total: number;
  readonly verifications_pending: number;
  readonly verifications_completed: number;
  readonly listings_total: number;
  readonly listings_published: number;
  readonly listings_paused: number;
  readonly listings_rent_min: number | null;
  readonly listings_rent_max: number | null;
  readonly listings_rent_avg: number | null;
  readonly apartments_total: number;
  readonly contracts_active: number;
  readonly rent_due_this_month: number;
  readonly contracts_rent_min: number | null;
  readonly contracts_rent_max: number | null;
  readonly contracts_rent_avg: number | null;
  readonly property_reviews_total: number;
  readonly person_reviews_total: number;
  readonly assignments_total: number;
  readonly assignments_completed: number;
}

describe('admin dashboard views & statistical report PostgreSQL functions', () => {
  it('computes accurate deltas, min/max/avg/sum, and signups_by_day via views + report functions', async () => {
    await inRollbackTransaction(async (db) => {
      const beforeKpis = firstRow(
        await db.query<KpisRow>(`SELECT * FROM v_admin_dashboard_kpis`),
      );

      const landlordSuffix = unique('dash_ll');
      const tenantSuffix = unique('dash_tn');
      const staffSuffix = unique('dash_st');
      const cityName = unique('DashCity');

      const landlordUser = firstRow(
        await db.query<{ user_id: string }>(
          `INSERT INTO users (user_name, email, national_id, role_type, account_status, email_verified_at)
           VALUES ($1, $2, $3, 'landlord', 'active', now())
           RETURNING user_id::text`,
          [
            landlordSuffix,
            `${landlordSuffix}@nuzulna.test`,
            uniqueNationalId(),
          ],
        ),
      );
      await db.query(
        `INSERT INTO landlords (landlord_id, owner_type, business_name, business_phone)
         VALUES ($1, 'agency', 'Nuzulna Homes', '+201000000001')`,
        [landlordUser.user_id],
      );

      const tenantUser = firstRow(
        await db.query<{ user_id: string }>(
          `INSERT INTO users (user_name, email, national_id, role_type, account_status, email_verified_at)
           VALUES ($1, $2, $3, 'standard', 'active', now())
           RETURNING user_id::text`,
          [tenantSuffix, `${tenantSuffix}@nuzulna.test`, uniqueNationalId()],
        ),
      );
      await db.query(
        `INSERT INTO user_credentials (user_id, password_hash, locked_until)
         VALUES ($1, 'hash', now() + interval '2 hours')`,
        [tenantUser.user_id],
      );

      const staffUser = firstRow(
        await db.query<{ user_id: string }>(
          `INSERT INTO users (user_name, email, national_id, role_type, account_status, email_verified_at)
           VALUES ($1, $2, $3, 'staff', 'active', now())
           RETURNING user_id::text`,
          [staffSuffix, `${staffSuffix}@nuzulna.test`, uniqueNationalId()],
        ),
      );
      await db.query(
        `INSERT INTO staff (staff_id, job_title, salary, hire_date, working_hours, status, staff_type)
         VALUES ($1, 'Inspector', 8000, DATE '2026-12-01', 40, 'active', 'field')`,
        [staffUser.user_id],
      );

      const apt = firstRow(
        await db.query<{ id: string }>(
          `INSERT INTO apartments (landlord_id, neighborhood, city, street_address, latitude, longitude, floor_number, total_area_m2, bedroom_count, bathroom_count, furnished, rating)
           VALUES ($1, 'Maadi', $2, '10 Nile St', 30.0, 31.2, 2, 120.00, 2, 1, true, 4.50)
           RETURNING id::text`,
          [landlordUser.user_id, cityName],
        ),
      );

      await db.query(
        `INSERT INTO rooms (apartment_id, room_number, capacity, has_private_bathroom, furnished)
         VALUES ($1, 1, 1, false, true), ($1, 2, 1, false, true)`,
        [apt.id],
      );

      const pubListing = firstRow(
        await db.query<{ id: string }>(
          `INSERT INTO listings (apartment_id, room_number, title, rental_mode, description, rent, deposit, listing_status)
           VALUES ($1, 1, 'Room 1', 'rooms', 'Sunny room', 4000.00, 4000.00, 'published')
           RETURNING id::text`,
          [apt.id],
        ),
      );
      await db.query(
        `INSERT INTO listings (apartment_id, room_number, title, rental_mode, description, rent, deposit, listing_status)
         VALUES ($1, 2, 'Room 2', 'rooms', 'Paused room', 9000.00, 9000.00, 'paused')`,
        [apt.id],
      );

      await db.query(
        `INSERT INTO verification_requests (apartment_id, status)
         VALUES ($1, 'pending')`,
        [apt.id],
      );

      const app = firstRow(
        await db.query<{ id: string }>(
          `INSERT INTO rental_applications (user_id, listing_id, status, requested_start, requested_end)
           VALUES ($1, $2, 'approved', now() - interval '5 days', now() + interval '25 days')
           RETURNING id::text`,
          [tenantUser.user_id, pubListing.id],
        ),
      );
      await db.query(
        `INSERT INTO contracts (rental_application_id, status, planned_start, planned_end, deposit_amount, agreed_rent, contract_terms)
         VALUES ($1, 'active', now() - interval '5 days', now() + interval '25 days', 4000.00, 4500.00, 'Standard terms')`,
        [app.id],
      );

      await db.query(
        `INSERT INTO staff_assignments (staff_id, concern_code, work_status)
         VALUES ($1, 'verification', 'completed'), ($1, 'viewing', 'assigned')`,
        [staffUser.user_id],
      );

      const afterKpis = firstRow(
        await db.query<KpisRow>(`SELECT * FROM v_admin_dashboard_kpis`),
      );

      expect(afterKpis.users_total - beforeKpis.users_total).toBe(3);
      expect(afterKpis.users_landlord - beforeKpis.users_landlord).toBe(1);
      expect(afterKpis.users_standard - beforeKpis.users_standard).toBe(1);
      expect(afterKpis.users_staff - beforeKpis.users_staff).toBe(1);
      expect(afterKpis.users_locked - beforeKpis.users_locked).toBe(1);
      expect(afterKpis.apartments_total - beforeKpis.apartments_total).toBe(1);
      expect(afterKpis.listings_published - beforeKpis.listings_published).toBe(
        1,
      );
      expect(afterKpis.listings_paused - beforeKpis.listings_paused).toBe(1);
      expect(
        afterKpis.verifications_pending - beforeKpis.verifications_pending,
      ).toBe(1);
      expect(afterKpis.contracts_active - beforeKpis.contracts_active).toBe(1);
      expect(
        Number(
          (
            afterKpis.rent_due_this_month - beforeKpis.rent_due_this_month
          ).toFixed(2),
        ),
      ).toBe(4500);
      expect(afterKpis.assignments_total - beforeKpis.assignments_total).toBe(
        2,
      );
      expect(
        afterKpis.assignments_completed - beforeKpis.assignments_completed,
      ).toBe(1);

      const signups = await db.query<{
        signup_date: string;
        signup_count: number;
      }>(`SELECT * FROM v_admin_signups_by_day`);
      expect(signups.rows).toHaveLength(7);

      const cityReport = await db.query<{
        city: string;
        apartments_count: number;
        published_listings_count: number;
        active_contracts_count: number;
        min_rent: number;
        avg_rent: number;
        max_rent: number;
        avg_rating: number;
      }>(
        `SELECT * FROM admin_report_properties_by_city('city', 'asc', 50) WHERE city = $1`,
        [cityName],
      );
      expect(cityReport.rows).toEqual([
        {
          city: cityName,
          neighborhood: 'Maadi',
          apartments_count: 1,
          published_listings_count: 1,
          active_contracts_count: 1,
          min_rent: 4000,
          avg_rent: 4000,
          max_rent: 4000,
          avg_rating: 4.5,
        },
      ]);

      const staffReport = await db.query<{
        staff_id: string;
        total_assignments: number;
        completed_count: number;
        active_count: number;
        completion_rate: number;
      }>(
        `SELECT staff_id, total_assignments, completed_count, active_count, completion_rate
         FROM admin_report_staff_performance('field', 'completed_count', 'desc', 50)
         WHERE staff_id = $1`,
        [staffUser.user_id],
      );
      expect(staffReport.rows).toEqual([
        {
          staff_id: staffUser.user_id,
          total_assignments: 2,
          completed_count: 1,
          active_count: 1,
          completion_rate: 50,
        },
      ]);

      const landlordReport = await db.query<{
        landlord_id: string;
        apartments_count: number;
        published_listings_count: number;
        active_contracts_count: number;
        active_monthly_rent: number;
        avg_contract_rent: number;
      }>(
        `SELECT landlord_id, apartments_count, published_listings_count, active_contracts_count, active_monthly_rent, avg_contract_rent
         FROM admin_report_landlord_revenue('agency', 'active_monthly_rent', 'desc', 50)
         WHERE landlord_id = $1`,
        [landlordUser.user_id],
      );
      expect(landlordReport.rows).toEqual([
        {
          landlord_id: landlordUser.user_id,
          apartments_count: 1,
          published_listings_count: 1,
          active_contracts_count: 1,
          active_monthly_rent: 4500,
          avg_contract_rent: 4500,
        },
      ]);
    });
  });
});
