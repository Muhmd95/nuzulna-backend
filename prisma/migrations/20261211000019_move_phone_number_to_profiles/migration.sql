-- Move phone_number from users to profiles with unique constraint,
-- backfill existing rows, and update staff views before dropping users.phone_number.

ALTER TABLE profiles
  ADD COLUMN phone_number VARCHAR(20),
  ADD CONSTRAINT uq_profiles_phone_number UNIQUE (phone_number);

UPDATE profiles p
SET phone_number = u.phone_number
FROM users u
WHERE u.user_id = p.user_id
  AND u.phone_number IS NOT NULL;

CREATE OR REPLACE VIEW v_moderator_staff_directory AS
SELECT
  s.staff_id,
  u.user_name,
  u.email,
  p.phone_number,
  p.display_name,
  p.profile_picture_url,
  s.job_title,
  s.staff_type,
  s.working_hours,
  s.status AS staff_status,
  u.account_status,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status IN ('assigned', 'accepted', 'in_progress')
  )::int AS active_assignments_count,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status = 'in_progress'
  )::int AS in_progress_count,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status = 'completed'
      AND sa.completed_at >= date_trunc('day', now())
  )::int AS completed_today_count,
  u.created_at,
  s.updated_at
FROM staff s
INNER JOIN users u ON u.user_id = s.staff_id
LEFT JOIN profiles p ON p.user_id = s.staff_id
LEFT JOIN staff_assignments sa ON sa.staff_id = s.staff_id
GROUP BY
  s.staff_id,
  u.user_name,
  u.email,
  p.phone_number,
  p.display_name,
  p.profile_picture_url,
  s.job_title,
  s.staff_type,
  s.working_hours,
  s.status,
  u.account_status,
  u.created_at,
  s.updated_at;

CREATE OR REPLACE VIEW v_admin_staff_overview AS
SELECT
  s.staff_id,
  u.user_name,
  u.email,
  p.phone_number,
  u.national_id,
  p.display_name,
  s.job_title,
  s.staff_type,
  s.salary,
  s.hire_date,
  s.working_hours,
  s.status AS staff_status,
  u.account_status,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status IN ('assigned', 'accepted', 'in_progress')
  )::int AS active_assignments_count,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status = 'completed'
  )::int AS total_completed_count,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status = 'declined'
  )::int AS total_declined_count,
  u.created_at,
  s.updated_at
FROM staff s
INNER JOIN users u ON u.user_id = s.staff_id
LEFT JOIN profiles p ON p.user_id = s.staff_id
LEFT JOIN staff_assignments sa ON sa.staff_id = s.staff_id
GROUP BY
  s.staff_id,
  u.user_name,
  u.email,
  p.phone_number,
  u.national_id,
  p.display_name,
  s.job_title,
  s.staff_type,
  s.salary,
  s.hire_date,
  s.working_hours,
  s.status,
  u.account_status,
  u.created_at,
  s.updated_at;

ALTER TABLE users
  DROP CONSTRAINT uq_users_phone_number,
  DROP COLUMN phone_number;
