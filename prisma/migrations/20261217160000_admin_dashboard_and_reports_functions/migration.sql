-- Admin dashboard managerial KPIs & signups-by-day views (Africa/Cairo)
-- + 3 detailed statistical report functions + 3 partial indexes.

-- =========================================================
-- Partial Indexes
-- =========================================================

CREATE INDEX IF NOT EXISTS idx_apartments_rating_desc
  ON apartments (rating DESC)
  WHERE rating IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_rating_value_desc
  ON profiles (rating_value DESC)
  WHERE rating_value IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_credentials_locked_until
  ON user_credentials (locked_until)
  WHERE locked_until IS NOT NULL;

-- =========================================================
-- 1. View: Managerial Dashboard KPIs (single flat row)
-- =========================================================

CREATE OR REPLACE VIEW v_admin_dashboard_kpis AS
WITH bounds AS (
  SELECT
    now() AS v_now,
    (now() AT TIME ZONE 'Africa/Cairo')::date AS v_today_local,
    (((now() AT TIME ZONE 'Africa/Cairo')::date - 6)::timestamp AT TIME ZONE 'Africa/Cairo') AS v_week_start_utc,
    (date_trunc('month', (now() AT TIME ZONE 'Africa/Cairo')::date::timestamp) AT TIME ZONE 'Africa/Cairo') AS v_month_start_utc,
    ((date_trunc('month', (now() AT TIME ZONE 'Africa/Cairo')::date::timestamp) + interval '1 month') AT TIME ZONE 'Africa/Cairo') AS v_next_month_start
),
u_stats AS (
  SELECT
    COUNT(*)::int AS total,
    COUNT(*) FILTER (WHERE role_type = 'standard')::int AS standard_cnt,
    COUNT(*) FILTER (WHERE role_type = 'landlord')::int AS landlord_cnt,
    COUNT(*) FILTER (WHERE role_type = 'staff')::int AS staff_cnt,
    COUNT(*) FILTER (WHERE role_type = 'moderator')::int AS moderator_cnt,
    COUNT(*) FILTER (WHERE role_type = 'admin')::int AS admin_cnt,
    COUNT(*) FILTER (WHERE created_at >= b.v_week_start_utc)::int AS new_7d,
    COUNT(*) FILTER (WHERE role_type = 'landlord' AND created_at >= b.v_week_start_utc)::int AS landlords_new_7d
  FROM users
  CROSS JOIN bounds b
),
locked_stats AS (
  SELECT COUNT(*)::int AS locked_cnt
  FROM user_credentials uc
  CROSS JOIN bounds b
  WHERE uc.locked_until IS NOT NULL
    AND uc.locked_until > b.v_now
),
v_stats AS (
  SELECT
    COUNT(*)::int AS total,
    COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_cnt,
    COUNT(*) FILTER (WHERE status = 'assigned')::int AS assigned_cnt,
    COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_cnt,
    COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_cnt
  FROM verification_requests
),
l_stats AS (
  SELECT
    COUNT(*)::int AS total,
    COUNT(*) FILTER (WHERE listing_status = 'published')::int AS published_cnt,
    COUNT(*) FILTER (WHERE listing_status = 'paused')::int AS paused_cnt,
    COUNT(*) FILTER (WHERE listing_status = 'archived')::int AS archived_cnt,
    ROUND(MIN(rent) FILTER (WHERE listing_status = 'published'), 2)::double precision AS rent_min,
    ROUND(MAX(rent) FILTER (WHERE listing_status = 'published'), 2)::double precision AS rent_max,
    ROUND(AVG(rent) FILTER (WHERE listing_status = 'published'), 2)::double precision AS rent_avg
  FROM listings
),
a_stats AS (
  SELECT
    COUNT(*)::int AS total,
    COUNT(*) FILTER (WHERE created_at >= b.v_week_start_utc)::int AS new_7d,
    COUNT(*) FILTER (WHERE rating IS NOT NULL)::int AS rated_cnt,
    ROUND(AVG(rating), 2)::double precision AS rating_avg,
    ROUND(MIN(rating), 2)::double precision AS rating_min,
    ROUND(MAX(rating), 2)::double precision AS rating_max
  FROM apartments
  CROSS JOIN bounds b
),
c_stats AS (
  SELECT
    COUNT(*) FILTER (WHERE status = 'active')::int AS active_cnt,
    COUNT(*) FILTER (
      WHERE status = 'active'
        AND planned_end >= b.v_month_start_utc
        AND planned_end < b.v_next_month_start
    )::int AS ending_month_cnt,
    COALESCE(
      ROUND(
        SUM(agreed_rent) FILTER (
          WHERE status = 'active'
            AND planned_start < b.v_next_month_start
            AND planned_end > b.v_month_start_utc
        ),
        2
      ),
      0
    )::double precision AS due_this_month,
    ROUND(MIN(agreed_rent) FILTER (WHERE status = 'active'), 2)::double precision AS rent_min,
    ROUND(MAX(agreed_rent) FILTER (WHERE status = 'active'), 2)::double precision AS rent_max,
    ROUND(AVG(agreed_rent) FILTER (WHERE status = 'active'), 2)::double precision AS rent_avg
  FROM contracts
  CROSS JOIN bounds b
),
pr_stats AS (
  SELECT
    COUNT(*)::int AS total,
    ROUND(AVG(rating), 2)::double precision AS avg_r,
    ROUND(MIN(rating), 2)::double precision AS min_r,
    ROUND(MAX(rating), 2)::double precision AS max_r
  FROM property_reviews
),
per_stats AS (
  SELECT
    COUNT(*)::int AS total,
    ROUND(AVG(rating), 2)::double precision AS avg_r,
    ROUND(MIN(rating), 2)::double precision AS min_r,
    ROUND(MAX(rating), 2)::double precision AS max_r
  FROM person_reviews
),
asgn_stats AS (
  SELECT
    COUNT(*)::int AS total,
    COUNT(*) FILTER (WHERE work_status = 'assigned')::int AS assigned_cnt,
    COUNT(*) FILTER (WHERE work_status = 'accepted')::int AS accepted_cnt,
    COUNT(*) FILTER (WHERE work_status = 'in_progress')::int AS in_progress_cnt,
    COUNT(*) FILTER (WHERE work_status = 'completed')::int AS completed_cnt,
    COUNT(*) FILTER (WHERE work_status = 'declined')::int AS declined_cnt,
    COUNT(*) FILTER (WHERE work_status = 'no_show')::int AS no_show_cnt,
    COUNT(*) FILTER (WHERE work_status = 'cancelled')::int AS cancelled_cnt
  FROM staff_assignments
)
SELECT
  b.v_now AS generated_at,
  u.total AS users_total,
  u.standard_cnt AS users_standard,
  u.landlord_cnt AS users_landlord,
  u.staff_cnt AS users_staff,
  u.moderator_cnt AS users_moderator,
  u.admin_cnt AS users_admin,
  u.new_7d AS users_new_last_7_days,
  u.landlords_new_7d AS landlords_new_last_7_days,
  lk.locked_cnt AS users_locked,
  v.total AS verifications_total,
  v.pending_cnt AS verifications_pending,
  v.assigned_cnt AS verifications_assigned,
  v.completed_cnt AS verifications_completed,
  v.cancelled_cnt AS verifications_cancelled,
  l.total AS listings_total,
  l.published_cnt AS listings_published,
  l.paused_cnt AS listings_paused,
  l.archived_cnt AS listings_archived,
  l.rent_min AS listings_rent_min,
  l.rent_max AS listings_rent_max,
  l.rent_avg AS listings_rent_avg,
  a.total AS apartments_total,
  a.new_7d AS apartments_new_last_7_days,
  a.rated_cnt AS apartments_rated_count,
  a.rating_avg AS apartments_rating_avg,
  a.rating_min AS apartments_rating_min,
  a.rating_max AS apartments_rating_max,
  c.active_cnt AS contracts_active,
  c.ending_month_cnt AS contracts_ending_this_month,
  c.due_this_month AS rent_due_this_month,
  c.rent_min AS contracts_rent_min,
  c.rent_max AS contracts_rent_max,
  c.rent_avg AS contracts_rent_avg,
  pr.total AS property_reviews_total,
  pr.avg_r AS property_reviews_avg_rating,
  pr.min_r AS property_reviews_min_rating,
  pr.max_r AS property_reviews_max_rating,
  per.total AS person_reviews_total,
  per.avg_r AS person_reviews_avg_rating,
  per.min_r AS person_reviews_min_rating,
  per.max_r AS person_reviews_max_rating,
  asgn.total AS assignments_total,
  asgn.assigned_cnt AS assignments_assigned,
  asgn.accepted_cnt AS assignments_accepted,
  asgn.in_progress_cnt AS assignments_in_progress,
  asgn.completed_cnt AS assignments_completed,
  asgn.declined_cnt AS assignments_declined,
  asgn.no_show_cnt AS assignments_no_show,
  asgn.cancelled_cnt AS assignments_cancelled
FROM bounds b
CROSS JOIN u_stats u
CROSS JOIN locked_stats lk
CROSS JOIN v_stats v
CROSS JOIN l_stats l
CROSS JOIN a_stats a
CROSS JOIN c_stats c
CROSS JOIN pr_stats pr
CROSS JOIN per_stats per
CROSS JOIN asgn_stats asgn;

-- =========================================================
-- 2. View: Signups per Day (7 local calendar days in Africa/Cairo)
-- =========================================================

CREATE OR REPLACE VIEW v_admin_signups_by_day AS
WITH bounds AS (
  SELECT
    (now() AT TIME ZONE 'Africa/Cairo')::date AS v_today_local,
    (((now() AT TIME ZONE 'Africa/Cairo')::date - 6)::timestamp AT TIME ZONE 'Africa/Cairo') AS v_week_start_utc
)
SELECT
  to_char(d.day, 'YYYY-MM-DD') AS signup_date,
  COALESCE(c.cnt, 0)::int      AS signup_count
FROM bounds b
CROSS JOIN LATERAL generate_series(
  b.v_today_local - 6,
  b.v_today_local,
  interval '1 day'
) AS d(day)
LEFT JOIN (
  SELECT
    (u.created_at AT TIME ZONE 'Africa/Cairo')::date AS signup_day,
    COUNT(*)::int                                    AS cnt
  FROM users u
  CROSS JOIN bounds b2
  WHERE u.created_at >= b2.v_week_start_utc
  GROUP BY 1
) c ON c.signup_day = d.day::date
ORDER BY d.day ASC;

-- =========================================================
-- 3. Detailed Report #1: Properties & Rent by City / Neighborhood
-- =========================================================

CREATE OR REPLACE FUNCTION admin_report_properties_by_city(
  p_sort_by  text DEFAULT 'apartments_count',
  p_sort_dir text DEFAULT 'desc',
  p_limit    int  DEFAULT 20
)
RETURNS TABLE (
  city                     text,
  neighborhood             text,
  apartments_count         int,
  published_listings_count int,
  active_contracts_count   int,
  min_rent                 double precision,
  avg_rent                 double precision,
  max_rent                 double precision,
  avg_rating               double precision
)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_limit int  := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_dir   text := LOWER(COALESCE(p_sort_dir, 'desc'));
  v_sort  text := LOWER(COALESCE(p_sort_by, 'apartments_count'));
BEGIN
  RETURN QUERY
  WITH listing_per_apt AS (
    SELECT
      l.apartment_id,
      COUNT(*) FILTER (WHERE l.listing_status = 'published')::int AS published_count,
      MIN(l.rent) FILTER (WHERE l.listing_status = 'published')   AS min_pub_rent,
      MAX(l.rent) FILTER (WHERE l.listing_status = 'published')   AS max_pub_rent,
      SUM(l.rent) FILTER (WHERE l.listing_status = 'published')   AS sum_pub_rent
    FROM listings l
    GROUP BY l.apartment_id
  ),
  contract_per_apt AS (
    SELECT
      l.apartment_id,
      COUNT(*)::int AS active_count
    FROM contracts c
    JOIN rental_applications ra ON ra.id = c.rental_application_id
    JOIN listings l ON l.id = ra.listing_id
    WHERE c.status = 'active'
    GROUP BY l.apartment_id
  ),
  grouped AS (
    SELECT
      a.city::text                                                        AS r_city,
      a.neighborhood::text                                                AS r_neighborhood,
      COUNT(a.id)::int                                                    AS r_apartments_count,
      COALESCE(SUM(lpa.published_count), 0)::int                          AS r_published_listings_count,
      COALESCE(SUM(cpa.active_count), 0)::int                             AS r_active_contracts_count,
      ROUND(MIN(lpa.min_pub_rent), 2)::double precision                   AS r_min_rent,
      ROUND(
        SUM(lpa.sum_pub_rent) / NULLIF(SUM(lpa.published_count), 0),
        2
      )::double precision                                                 AS r_avg_rent,
      ROUND(MAX(lpa.max_pub_rent), 2)::double precision                   AS r_max_rent,
      ROUND(AVG(a.rating), 2)::double precision                           AS r_avg_rating
    FROM apartments a
    LEFT JOIN listing_per_apt lpa ON lpa.apartment_id = a.id
    LEFT JOIN contract_per_apt cpa ON cpa.apartment_id = a.id
    GROUP BY a.city, a.neighborhood
  )
  SELECT
    g.r_city,
    g.r_neighborhood,
    g.r_apartments_count,
    g.r_published_listings_count,
    g.r_active_contracts_count,
    g.r_min_rent,
    g.r_avg_rent,
    g.r_max_rent,
    g.r_avg_rating
  FROM grouped g
  ORDER BY
    CASE WHEN v_dir = 'asc'  AND v_sort = 'city'                     THEN g.r_city END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'city'                     THEN g.r_city END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'apartments_count'         THEN g.r_apartments_count::double precision END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'apartments_count'         THEN g.r_apartments_count::double precision END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'published_listings_count' THEN g.r_published_listings_count::double precision END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'published_listings_count' THEN g.r_published_listings_count::double precision END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'active_contracts_count'   THEN g.r_active_contracts_count::double precision END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'active_contracts_count'   THEN g.r_active_contracts_count::double precision END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'min_rent'                 THEN g.r_min_rent END ASC NULLS LAST,
    CASE WHEN v_dir = 'desc' AND v_sort = 'min_rent'                 THEN g.r_min_rent END DESC NULLS LAST,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'avg_rent'                 THEN g.r_avg_rent END ASC NULLS LAST,
    CASE WHEN v_dir = 'desc' AND v_sort = 'avg_rent'                 THEN g.r_avg_rent END DESC NULLS LAST,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'max_rent'                 THEN g.r_max_rent END ASC NULLS LAST,
    CASE WHEN v_dir = 'desc' AND v_sort = 'max_rent'                 THEN g.r_max_rent END DESC NULLS LAST,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'avg_rating'               THEN g.r_avg_rating END ASC NULLS LAST,
    CASE WHEN v_dir = 'desc' AND v_sort = 'avg_rating'               THEN g.r_avg_rating END DESC NULLS LAST,
    g.r_city ASC,
    g.r_neighborhood ASC
  LIMIT v_limit;
END;
$$;

-- =========================================================
-- 4. Detailed Report #2: Staff Performance
-- =========================================================

CREATE OR REPLACE FUNCTION admin_report_staff_performance(
  p_staff_type text DEFAULT NULL,
  p_sort_by    text DEFAULT 'completed_count',
  p_sort_dir   text DEFAULT 'desc',
  p_limit      int  DEFAULT 20
)
RETURNS TABLE (
  staff_id          text,
  user_name         text,
  display_name      text,
  job_title         text,
  staff_type        text,
  staff_status      text,
  total_assignments int,
  active_count      int,
  completed_count   int,
  declined_count    int,
  no_show_count     int,
  cancelled_count   int,
  completion_rate   double precision
)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_limit int  := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_dir   text := LOWER(COALESCE(p_sort_dir, 'desc'));
  v_sort  text := LOWER(COALESCE(p_sort_by, 'completed_count'));
BEGIN
  RETURN QUERY
  WITH grouped AS (
    SELECT
      s.staff_id                                                                             AS r_staff_id_num,
      s.staff_id::text                                                                       AS r_staff_id,
      u.user_name::text                                                                      AS r_user_name,
      p.display_name::text                                                                   AS r_display_name,
      s.job_title::text                                                                      AS r_job_title,
      s.staff_type::text                                                                     AS r_staff_type,
      s.status::text                                                                         AS r_staff_status,
      COUNT(sa.assignment_id)::int                                                           AS r_total_assignments,
      COUNT(sa.assignment_id) FILTER (
        WHERE sa.work_status IN ('assigned', 'accepted', 'in_progress')
      )::int                                                                                 AS r_active_count,
      COUNT(sa.assignment_id) FILTER (WHERE sa.work_status = 'completed')::int               AS r_completed_count,
      COUNT(sa.assignment_id) FILTER (WHERE sa.work_status = 'declined')::int                AS r_declined_count,
      COUNT(sa.assignment_id) FILTER (WHERE sa.work_status = 'no_show')::int                 AS r_no_show_count,
      COUNT(sa.assignment_id) FILTER (WHERE sa.work_status = 'cancelled')::int               AS r_cancelled_count,
      ROUND(
        (COUNT(sa.assignment_id) FILTER (WHERE sa.work_status = 'completed')) * 100.0
        / NULLIF(COUNT(sa.assignment_id), 0),
        2
      )::double precision                                                                    AS r_completion_rate
    FROM staff s
    JOIN users u ON u.user_id = s.staff_id
    LEFT JOIN profiles p ON p.user_id = s.staff_id
    LEFT JOIN staff_assignments sa ON sa.staff_id = s.staff_id
    WHERE p_staff_type IS NULL OR s.staff_type::text = p_staff_type
    GROUP BY
      s.staff_id,
      u.user_name,
      p.display_name,
      s.job_title,
      s.staff_type,
      s.status
  )
  SELECT
    g.r_staff_id,
    g.r_user_name,
    g.r_display_name,
    g.r_job_title,
    g.r_staff_type,
    g.r_staff_status,
    g.r_total_assignments,
    g.r_active_count,
    g.r_completed_count,
    g.r_declined_count,
    g.r_no_show_count,
    g.r_cancelled_count,
    g.r_completion_rate
  FROM grouped g
  ORDER BY
    CASE WHEN v_dir = 'asc'  AND v_sort = 'user_name'         THEN g.r_user_name END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'user_name'         THEN g.r_user_name END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'completed_count'   THEN g.r_completed_count::double precision END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'completed_count'   THEN g.r_completed_count::double precision END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'total_assignments' THEN g.r_total_assignments::double precision END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'total_assignments' THEN g.r_total_assignments::double precision END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'active_count'      THEN g.r_active_count::double precision END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'active_count'      THEN g.r_active_count::double precision END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'declined_count'    THEN g.r_declined_count::double precision END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'declined_count'    THEN g.r_declined_count::double precision END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'completion_rate'   THEN g.r_completion_rate END ASC NULLS LAST,
    CASE WHEN v_dir = 'desc' AND v_sort = 'completion_rate'   THEN g.r_completion_rate END DESC NULLS LAST,
    g.r_staff_id_num ASC
  LIMIT v_limit;
END;
$$;

-- =========================================================
-- 5. Detailed Report #3: Landlord Revenue & Contracts (6-table join)
-- =========================================================

CREATE OR REPLACE FUNCTION admin_report_landlord_revenue(
  p_owner_type text DEFAULT NULL,
  p_sort_by    text DEFAULT 'active_monthly_rent',
  p_sort_dir   text DEFAULT 'desc',
  p_limit      int  DEFAULT 20
)
RETURNS TABLE (
  landlord_id               text,
  user_name                 text,
  business_name             text,
  owner_type                text,
  apartments_count          int,
  published_listings_count  int,
  active_contracts_count    int,
  completed_contracts_count int,
  active_monthly_rent       double precision,
  avg_contract_rent         double precision,
  avg_apartment_rating      double precision
)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_limit int  := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_dir   text := LOWER(COALESCE(p_sort_dir, 'desc'));
  v_sort  text := LOWER(COALESCE(p_sort_by, 'active_monthly_rent'));
BEGIN
  RETURN QUERY
  WITH apt_stats AS (
    SELECT
      a.landlord_id,
      COUNT(a.id)::int                                   AS apt_count,
      ROUND(AVG(a.rating), 2)::double precision          AS avg_rating
    FROM apartments a
    GROUP BY a.landlord_id
  ),
  listing_stats AS (
    SELECT
      a.landlord_id,
      COUNT(li.id) FILTER (WHERE li.listing_status = 'published')::int AS pub_count
    FROM listings li
    JOIN apartments a ON a.id = li.apartment_id
    GROUP BY a.landlord_id
  ),
  contract_stats AS (
    SELECT
      a.landlord_id,
      COUNT(c.id) FILTER (WHERE c.status = 'active')::int                             AS active_cnt,
      COUNT(c.id) FILTER (WHERE c.status = 'completed')::int                          AS completed_cnt,
      COALESCE(
        ROUND(SUM(c.agreed_rent) FILTER (WHERE c.status = 'active'), 2),
        0
      )::double precision                                                             AS active_rent_sum,
      ROUND(AVG(c.agreed_rent) FILTER (WHERE c.status = 'active'), 2)::double precision AS active_rent_avg
    FROM contracts c
    JOIN rental_applications ra ON ra.id = c.rental_application_id
    JOIN listings li ON li.id = ra.listing_id
    JOIN apartments a ON a.id = li.apartment_id
    GROUP BY a.landlord_id
  ),
  grouped AS (
    SELECT
      l.landlord_id                                      AS r_landlord_id_num,
      l.landlord_id::text                                AS r_landlord_id,
      u.user_name::text                                  AS r_user_name,
      l.business_name::text                              AS r_business_name,
      l.owner_type::text                                 AS r_owner_type,
      COALESCE(ast.apt_count, 0)::int                    AS r_apartments_count,
      COALESCE(lst.pub_count, 0)::int                    AS r_published_listings_count,
      COALESCE(cst.active_cnt, 0)::int                   AS r_active_contracts_count,
      COALESCE(cst.completed_cnt, 0)::int                AS r_completed_contracts_count,
      COALESCE(cst.active_rent_sum, 0)::double precision AS r_active_monthly_rent,
      cst.active_rent_avg                                AS r_avg_contract_rent,
      ast.avg_rating                                     AS r_avg_apartment_rating
    FROM landlords l
    JOIN users u ON u.user_id = l.landlord_id
    LEFT JOIN apt_stats ast ON ast.landlord_id = l.landlord_id
    LEFT JOIN listing_stats lst ON lst.landlord_id = l.landlord_id
    LEFT JOIN contract_stats cst ON cst.landlord_id = l.landlord_id
    WHERE p_owner_type IS NULL OR l.owner_type::text = p_owner_type
  )
  SELECT
    g.r_landlord_id,
    g.r_user_name,
    g.r_business_name,
    g.r_owner_type,
    g.r_apartments_count,
    g.r_published_listings_count,
    g.r_active_contracts_count,
    g.r_completed_contracts_count,
    g.r_active_monthly_rent,
    g.r_avg_contract_rent,
    g.r_avg_apartment_rating
  FROM grouped g
  ORDER BY
    CASE WHEN v_dir = 'asc'  AND v_sort = 'user_name'                THEN g.r_user_name END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'user_name'                THEN g.r_user_name END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'active_monthly_rent'      THEN g.r_active_monthly_rent END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'active_monthly_rent'      THEN g.r_active_monthly_rent END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'active_contracts_count'   THEN g.r_active_contracts_count::double precision END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'active_contracts_count'   THEN g.r_active_contracts_count::double precision END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'apartments_count'         THEN g.r_apartments_count::double precision END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'apartments_count'         THEN g.r_apartments_count::double precision END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'published_listings_count' THEN g.r_published_listings_count::double precision END ASC,
    CASE WHEN v_dir = 'desc' AND v_sort = 'published_listings_count' THEN g.r_published_listings_count::double precision END DESC,
    CASE WHEN v_dir = 'asc'  AND v_sort = 'avg_apartment_rating'     THEN g.r_avg_apartment_rating END ASC NULLS LAST,
    CASE WHEN v_dir = 'desc' AND v_sort = 'avg_apartment_rating'     THEN g.r_avg_apartment_rating END DESC NULLS LAST,
    g.r_landlord_id_num ASC
  LIMIT v_limit;
END;
$$;
