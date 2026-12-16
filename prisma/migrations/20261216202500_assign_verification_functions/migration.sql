-- Atomic single-round-trip dispatch functions for staff assignments and
-- apartment verification requests.
--
-- Ownership split:
--   1. ops_create_staff_assignment(...) — owned by `operations`: enforces staff
--      eligibility, concern-to-staff_type rules, overlapping schedule checks,
--      and creates both `staff_assignments` and the initial `assignment_events` row.
--   2. assign_verification_request(...) — owned by `properties/verification`:
--      locks and validates `verification_requests`, delegates assignment creation
--      to ops_create_staff_assignment(...), and links the request atomically.

CREATE OR REPLACE FUNCTION ops_create_staff_assignment(
  p_staff_id           BIGINT,
  p_assigned_by_mod_id BIGINT,
  p_actor_user_id      BIGINT,
  p_concern_code       concern_type,
  p_priority           assignment_priority DEFAULT 'normal',
  p_scheduled_start    TIMESTAMPTZ DEFAULT NULL,
  p_scheduled_end      TIMESTAMPTZ DEFAULT NULL,
  p_due_at             TIMESTAMPTZ DEFAULT NULL,
  p_notes              TEXT DEFAULT NULL
)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
  v_staff_status   staff_status;
  v_staff_type     staff_type;
  v_account_status account_status;
  v_required_type  staff_type;
  v_assignment_id  BIGINT;
BEGIN
  IF p_scheduled_start IS NOT NULL
     AND p_scheduled_end IS NOT NULL
     AND p_scheduled_end <= p_scheduled_start THEN
    RAISE EXCEPTION 'INVALID_SCHEDULE_WINDOW'
      USING ERRCODE = 'P0001';
  END IF;

  -- Lock staff row to serialize concurrent schedule-conflict checks for the same staff member.
  SELECT s.status, s.staff_type, u.account_status
    INTO v_staff_status, v_staff_type, v_account_status
  FROM staff s
  INNER JOIN users u ON u.user_id = s.staff_id
  WHERE s.staff_id = p_staff_id
  FOR UPDATE OF s;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'STAFF_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_staff_status <> 'active' OR v_account_status <> 'active' THEN
    RAISE EXCEPTION 'STAFF_INACTIVE:%', p_staff_id
      USING ERRCODE = 'P0001';
  END IF;

  v_required_type := CASE p_concern_code
    WHEN 'verification' THEN 'field'::staff_type
    WHEN 'viewing'      THEN 'field'::staff_type
    WHEN 'maintenance'  THEN 'field'::staff_type
    ELSE 'office'::staff_type
  END;

  IF v_staff_type <> v_required_type THEN
    RAISE EXCEPTION 'STAFF_TYPE_MISMATCH:%:%:%', p_concern_code, v_staff_type, v_required_type
      USING ERRCODE = 'P0001';
  END IF;

  IF p_scheduled_start IS NOT NULL AND p_scheduled_end IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM staff_assignments
      WHERE staff_id = p_staff_id
        AND work_status IN ('assigned', 'accepted', 'in_progress')
        AND scheduled_start IS NOT NULL
        AND scheduled_end IS NOT NULL
        AND scheduled_start < p_scheduled_end
        AND scheduled_end > p_scheduled_start
    ) THEN
      RAISE EXCEPTION 'STAFF_SCHEDULE_CONFLICT:%', p_staff_id
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  INSERT INTO staff_assignments (
    staff_id,
    assigned_by_mod_id,
    concern_code,
    work_status,
    priority,
    scheduled_start,
    scheduled_end,
    due_at,
    notes
  )
  VALUES (
    p_staff_id,
    p_assigned_by_mod_id,
    p_concern_code,
    'assigned',
    COALESCE(p_priority, 'normal'),
    p_scheduled_start,
    p_scheduled_end,
    p_due_at,
    p_notes
  )
  RETURNING assignment_id INTO v_assignment_id;

  INSERT INTO assignment_events (
    assignment_id,
    event_type,
    from_status,
    to_status,
    from_staff_id,
    to_staff_id,
    actor_user_id,
    note
  )
  VALUES (
    v_assignment_id,
    'created',
    NULL,
    'assigned',
    NULL,
    p_staff_id,
    p_actor_user_id,
    p_notes
  );

  RETURN v_assignment_id;
END;
$$;

CREATE OR REPLACE FUNCTION assign_verification_request(
  p_request_id         BIGINT,
  p_staff_id           BIGINT,
  p_assigned_by_mod_id BIGINT,
  p_actor_user_id      BIGINT,
  p_priority           assignment_priority DEFAULT 'normal',
  p_scheduled_start    TIMESTAMPTZ DEFAULT NULL,
  p_scheduled_end      TIMESTAMPTZ DEFAULT NULL,
  p_due_at             TIMESTAMPTZ DEFAULT NULL,
  p_notes              TEXT DEFAULT NULL
)
RETURNS TABLE (
  id             BIGINT,
  apartment_id   BIGINT,
  assignment_id  BIGINT,
  status         verification_request_status,
  requested_date TIMESTAMPTZ,
  notes          TEXT,
  cancelled_at   TIMESTAMPTZ,
  cancel_reason  TEXT,
  created_at     TIMESTAMPTZ,
  updated_at     TIMESTAMPTZ
)
LANGUAGE plpgsql
AS $$
DECLARE
  v_status        verification_request_status;
  v_assignment_id BIGINT;
BEGIN
  -- Lock the verification request row first so concurrent dispatches serialize cleanly.
  SELECT vr.status
    INTO v_status
  FROM verification_requests vr
  WHERE vr.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VERIFICATION_REQUEST_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_status <> 'pending' THEN
    RAISE EXCEPTION 'INVALID_VERIFICATION_TRANSITION:%', v_status
      USING ERRCODE = 'P0001';
  END IF;

  -- Delegate staff eligibility, schedule check, assignment creation, and event audit to operations.
  v_assignment_id := ops_create_staff_assignment(
    p_staff_id,
    p_assigned_by_mod_id,
    p_actor_user_id,
    'verification'::concern_type,
    p_priority,
    p_scheduled_start,
    p_scheduled_end,
    p_due_at,
    p_notes
  );

  RETURN QUERY
  UPDATE verification_requests vr
  SET assignment_id = v_assignment_id,
      status = 'assigned'
  WHERE vr.id = p_request_id
  RETURNING
    vr.id,
    vr.apartment_id,
    vr.assignment_id,
    vr.status,
    vr.requested_date,
    vr.notes,
    vr.cancelled_at,
    vr.cancel_reason,
    vr.created_at,
    vr.updated_at;
END;
$$;
