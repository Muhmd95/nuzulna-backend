-- Atomic single-round-trip lifecycle functions for staff assignment completion/cancellation
-- and apartment verification request verify/reject/cancel workflows.
--
-- Ownership split:
--   1. ops_complete_staff_assignment(...) & ops_cancel_staff_assignment(...) — owned by `operations`:
--      lock `staff_assignments`, validate version/status transitions, update timestamps/row_version,
--      and record `assignment_events`.
--   2. verify_verification_request(...) & cancel_verification_request(...) — owned by `properties/verification`:
--      lock `verification_requests`, enforce caller/ownership access and status transitions,
--      delegate assignment completion/cancellation to `operations`, and update/return the request.

CREATE OR REPLACE FUNCTION ops_complete_staff_assignment(
  p_assignment_id   BIGINT,
  p_actor_user_id   BIGINT,
  p_outcome_summary TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_work_status     assignment_work_status;
  v_outcome_summary TEXT;
  v_now             TIMESTAMPTZ;
BEGIN
  SELECT work_status, outcome_summary
    INTO v_work_status, v_outcome_summary
  FROM staff_assignments
  WHERE assignment_id = p_assignment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ASSIGNMENT_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_work_status = 'completed' THEN
    RETURN;
  END IF;

  IF v_work_status NOT IN ('assigned', 'accepted', 'in_progress') THEN
    RAISE EXCEPTION 'INVALID_ASSIGNMENT_TRANSITION:complete:%', v_work_status
      USING ERRCODE = 'P0001';
  END IF;

  v_now := now();

  UPDATE staff_assignments
  SET work_status     = 'completed',
      completed_at    = v_now,
      closed_at       = v_now,
      outcome_summary = COALESCE(p_outcome_summary, v_outcome_summary),
      row_version     = row_version + 1
  WHERE assignment_id = p_assignment_id;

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
    p_assignment_id,
    'completed',
    v_work_status,
    'completed',
    NULL,
    NULL,
    p_actor_user_id,
    p_outcome_summary
  );
END;
$$;

CREATE OR REPLACE FUNCTION ops_cancel_staff_assignment(
  p_assignment_id           BIGINT,
  p_actor_user_id           BIGINT,
  p_closure_reason          TEXT,
  p_row_version             INT DEFAULT NULL,
  p_idempotent_if_cancelled BOOLEAN DEFAULT true
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_work_status assignment_work_status;
  v_row_version INT;
BEGIN
  SELECT work_status, row_version
    INTO v_work_status, v_row_version
  FROM staff_assignments
  WHERE assignment_id = p_assignment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ASSIGNMENT_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_row_version IS NOT NULL AND v_row_version <> p_row_version THEN
    RAISE EXCEPTION 'ASSIGNMENT_VERSION_CONFLICT'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_idempotent_if_cancelled AND v_work_status = 'cancelled' THEN
    RETURN;
  END IF;

  IF v_work_status NOT IN ('assigned', 'accepted', 'in_progress', 'declined', 'no_show') THEN
    RAISE EXCEPTION 'INVALID_ASSIGNMENT_TRANSITION:cancel:%', v_work_status
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE staff_assignments
  SET work_status    = 'cancelled',
      closed_at      = now(),
      closure_reason = p_closure_reason,
      row_version    = row_version + 1
  WHERE assignment_id = p_assignment_id;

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
    p_assignment_id,
    'cancelled',
    v_work_status,
    'cancelled',
    NULL,
    NULL,
    p_actor_user_id,
    p_closure_reason
  );
END;
$$;

CREATE OR REPLACE FUNCTION verify_verification_request(
  p_request_id        BIGINT,
  p_actor_user_id     BIGINT,
  p_is_privileged     BOOLEAN,
  p_verification_date TIMESTAMPTZ,
  p_findings          TEXT DEFAULT NULL
)
RETURNS TABLE (
  id                    BIGINT,
  apartment_id          BIGINT,
  assignment_id         BIGINT,
  status                verification_request_status,
  requested_date        TIMESTAMPTZ,
  notes                 TEXT,
  cancelled_at          TIMESTAMPTZ,
  cancel_reason         TEXT,
  created_at            TIMESTAMPTZ,
  updated_at            TIMESTAMPTZ,
  ver_request_id        BIGINT,
  ver_verification_date TIMESTAMPTZ,
  ver_result            verification_result,
  ver_findings          TEXT,
  ver_created_at        TIMESTAMPTZ,
  ver_updated_at        TIMESTAMPTZ
)
LANGUAGE plpgsql
AS $$
DECLARE
  v_status            verification_request_status;
  v_assignment_id     BIGINT;
  v_ver_request_id    BIGINT;
  v_ver_date          TIMESTAMPTZ;
  v_ver_result        verification_result;
  v_ver_findings      TEXT;
  v_ver_created_at    TIMESTAMPTZ;
  v_ver_updated_at    TIMESTAMPTZ;
BEGIN
  SELECT vr.status, vr.assignment_id
    INTO v_status, v_assignment_id
  FROM verification_requests vr
  WHERE vr.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VERIFICATION_REQUEST_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT p_is_privileged THEN
    IF v_assignment_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM staff_assignments sa
      WHERE sa.assignment_id = v_assignment_id
        AND sa.staff_id = p_actor_user_id
    ) THEN
      RAISE EXCEPTION 'VERIFICATION_ACCESS_DENIED:staff'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF v_status <> 'assigned' OR v_assignment_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_VERIFICATION_TRANSITION:verify:%', v_status
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO apartment_verifications (
    request_id,
    verification_date,
    result,
    findings
  )
  VALUES (
    p_request_id,
    p_verification_date,
    'passed',
    p_findings
  )
  RETURNING
    apartment_verifications.request_id,
    apartment_verifications.verification_date,
    apartment_verifications.result,
    apartment_verifications.findings,
    apartment_verifications.created_at,
    apartment_verifications.updated_at
  INTO
    v_ver_request_id,
    v_ver_date,
    v_ver_result,
    v_ver_findings,
    v_ver_created_at,
    v_ver_updated_at;

  PERFORM ops_complete_staff_assignment(
    v_assignment_id,
    p_actor_user_id,
    p_findings
  );

  RETURN QUERY
  UPDATE verification_requests vr
  SET status = 'completed'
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
    vr.updated_at,
    v_ver_request_id,
    v_ver_date,
    v_ver_result,
    v_ver_findings,
    v_ver_created_at,
    v_ver_updated_at;
END;
$$;

CREATE OR REPLACE FUNCTION cancel_verification_request(
  p_request_id                BIGINT,
  p_actor_user_id             BIGINT,
  p_access_mode               TEXT,
  p_action                    TEXT,
  p_cancelled_at              TIMESTAMPTZ,
  p_cancel_reason             TEXT DEFAULT NULL,
  p_assignment_closure_reason TEXT DEFAULT NULL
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
  v_landlord_id   BIGINT;
BEGIN
  SELECT vr.status, vr.assignment_id, a.landlord_id
    INTO v_status, v_assignment_id, v_landlord_id
  FROM verification_requests vr
  INNER JOIN apartments a ON a.id = vr.apartment_id
  WHERE vr.id = p_request_id
  FOR UPDATE OF vr;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VERIFICATION_REQUEST_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_access_mode = 'owner' THEN
    IF v_landlord_id <> p_actor_user_id THEN
      RAISE EXCEPTION 'VERIFICATION_ACCESS_DENIED:owner'
        USING ERRCODE = 'P0001';
    END IF;
  ELSIF p_access_mode = 'assigned_staff' THEN
    IF v_assignment_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM staff_assignments sa
      WHERE sa.assignment_id = v_assignment_id
        AND sa.staff_id = p_actor_user_id
    ) THEN
      RAISE EXCEPTION 'VERIFICATION_ACCESS_DENIED:staff'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF v_status NOT IN ('pending', 'assigned') THEN
    RAISE EXCEPTION 'INVALID_VERIFICATION_TRANSITION:%:%', p_action, v_status
      USING ERRCODE = 'P0001';
  END IF;

  IF v_assignment_id IS NOT NULL THEN
    PERFORM ops_cancel_staff_assignment(
      v_assignment_id,
      p_actor_user_id,
      COALESCE(p_assignment_closure_reason, p_cancel_reason, 'Verification request cancelled'),
      NULL,
      true
    );
  END IF;

  RETURN QUERY
  UPDATE verification_requests vr
  SET status        = 'cancelled',
      cancelled_at  = p_cancelled_at,
      cancel_reason = p_cancel_reason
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
