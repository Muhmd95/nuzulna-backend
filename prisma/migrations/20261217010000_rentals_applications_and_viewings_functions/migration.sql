-- Atomic PostgreSQL lifecycle functions for rentals/applications and rentals/viewings,
-- delegating staff assignment creation/completion/cancellation to operations functions.

CREATE OR REPLACE FUNCTION rentals_cancel_open_viewing_for_application(
  p_application_id BIGINT,
  p_actor_user_id  BIGINT,
  p_closure_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_request_id    BIGINT;
  v_assignment_id BIGINT;
BEGIN
  SELECT vr.id, vr.assignment_id
    INTO v_request_id, v_assignment_id
  FROM viewing_requests vr
  WHERE vr.rental_application_id = p_application_id
    AND vr.status IN ('pending', 'landlord_approved', 'approved')
  FOR UPDATE OF vr
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE viewing_requests
  SET status = 'cancelled',
      note = COALESCE(p_closure_reason, note),
      updated_at = now()
  WHERE id = v_request_id;

  UPDATE viewing_appointments
  SET outcome = 'cancelled',
      note = COALESCE(p_closure_reason, note),
      updated_at = now()
  WHERE request_id = v_request_id
    AND outcome IS NULL;

  IF v_assignment_id IS NOT NULL THEN
    PERFORM ops_cancel_staff_assignment(
      v_assignment_id,
      p_actor_user_id,
      COALESCE(p_closure_reason, 'Viewing request cancelled.')
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION rentals_assign_application(
  p_application_id     BIGINT,
  p_staff_id           BIGINT,
  p_assigned_by_mod_id BIGINT,
  p_actor_user_id      BIGINT,
  p_priority           assignment_priority DEFAULT 'normal',
  p_due_at             TIMESTAMPTZ DEFAULT NULL,
  p_notes              TEXT DEFAULT NULL
)
RETURNS TABLE(user_id BIGINT, assignment_id BIGINT)
LANGUAGE plpgsql
AS $$
DECLARE
  v_user_id       BIGINT;
  v_status        rental_application_status;
  v_assignment_id BIGINT;
BEGIN
  SELECT ra.user_id, ra.status, ra.assignment_id
    INTO v_user_id, v_status, v_assignment_id
  FROM rental_applications ra
  WHERE ra.id = p_application_id
  FOR UPDATE OF ra;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'APPLICATION_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_status <> 'landlord_approved' THEN
    RAISE EXCEPTION 'APPLICATION_NOT_LANDLORD_APPROVED'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_assignment_id IS NOT NULL THEN
    RAISE EXCEPTION 'APPLICATION_ALREADY_ASSIGNED'
      USING ERRCODE = 'P0001';
  END IF;

  v_assignment_id := ops_create_staff_assignment(
    p_staff_id,
    p_assigned_by_mod_id,
    p_actor_user_id,
    'application'::concern_type,
    COALESCE(p_priority, 'normal'),
    NULL,
    NULL,
    p_due_at,
    p_notes
  );

  UPDATE rental_applications
  SET assignment_id = v_assignment_id,
      updated_at = now()
  WHERE id = p_application_id;

  RETURN QUERY SELECT v_user_id, v_assignment_id;
END;
$$;

CREATE OR REPLACE FUNCTION rentals_close_application(
  p_application_id  BIGINT,
  p_actor_user_id   BIGINT,
  p_is_mod_or_admin BOOLEAN,
  p_action          TEXT,
  p_note            TEXT DEFAULT NULL
)
RETURNS TABLE(user_id BIGINT, assignment_id BIGINT)
LANGUAGE plpgsql
AS $$
DECLARE
  v_user_id           BIGINT;
  v_status            rental_application_status;
  v_assignment_id     BIGINT;
  v_assigned_staff_id BIGINT;
  v_reason            TEXT;
BEGIN
  SELECT ra.user_id, ra.status, ra.assignment_id, sa.staff_id
    INTO v_user_id, v_status, v_assignment_id, v_assigned_staff_id
  FROM rental_applications ra
  LEFT JOIN staff_assignments sa ON sa.assignment_id = ra.assignment_id
  WHERE ra.id = p_application_id
  FOR UPDATE OF ra;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'APPLICATION_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_action = 'withdraw' THEN
    IF v_user_id <> p_actor_user_id THEN
      RAISE EXCEPTION 'APPLICATION_ACCESS_DENIED:withdraw'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_status NOT IN ('pending', 'landlord_approved') THEN
      RAISE EXCEPTION 'INVALID_APPLICATION_TRANSITION:withdraw:%', v_status
        USING ERRCODE = 'P0001';
    END IF;

    UPDATE rental_applications
    SET status = 'withdrawn',
        note = COALESCE(p_note, note),
        updated_at = now()
    WHERE id = p_application_id;

    v_reason := COALESCE(p_note, 'Applicant withdrew rental application.');
  ELSIF p_action = 'staff_refuse' THEN
    IF NOT p_is_mod_or_admin AND v_assigned_staff_id IS DISTINCT FROM p_actor_user_id THEN
      RAISE EXCEPTION 'APPLICATION_ACCESS_DENIED:staff'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_status <> 'landlord_approved' THEN
      RAISE EXCEPTION 'INVALID_APPLICATION_TRANSITION:refuse:%', v_status
        USING ERRCODE = 'P0001';
    END IF;

    UPDATE rental_applications
    SET status = 'refused',
        note = COALESCE(p_note, note),
        updated_at = now()
    WHERE id = p_application_id;

    v_reason := COALESCE(p_note, 'Rental application refused during final review.');
  ELSE
    RAISE EXCEPTION 'INVALID_APPLICATION_ACTION:%', p_action
      USING ERRCODE = 'P0001';
  END IF;

  IF v_assignment_id IS NOT NULL THEN
    PERFORM ops_cancel_staff_assignment(v_assignment_id, p_actor_user_id, v_reason);
  END IF;

  PERFORM rentals_cancel_open_viewing_for_application(
    p_application_id,
    p_actor_user_id,
    v_reason
  );

  RETURN QUERY SELECT v_user_id, v_assignment_id;
END;
$$;

CREATE OR REPLACE FUNCTION rentals_approve_application(
  p_application_id  BIGINT,
  p_actor_user_id   BIGINT,
  p_is_mod_or_admin BOOLEAN,
  p_planned_start   TIMESTAMPTZ DEFAULT NULL,
  p_planned_end     TIMESTAMPTZ DEFAULT NULL,
  p_agreed_rent     NUMERIC DEFAULT NULL,
  p_deposit_amount  NUMERIC DEFAULT NULL,
  p_contract_terms  TEXT DEFAULT NULL,
  p_note            TEXT DEFAULT NULL
)
RETURNS TABLE(user_id BIGINT, contract_id BIGINT)
LANGUAGE plpgsql
AS $$
DECLARE
  v_user_id           BIGINT;
  v_status            rental_application_status;
  v_assignment_id     BIGINT;
  v_assigned_staff_id BIGINT;
  v_req_start         TIMESTAMPTZ;
  v_req_end           TIMESTAMPTZ;
  v_listing_rent      NUMERIC;
  v_listing_deposit   NUMERIC;
  v_listing_rules     TEXT;
  v_start             TIMESTAMPTZ;
  v_end               TIMESTAMPTZ;
  v_rent              NUMERIC;
  v_deposit           NUMERIC;
  v_terms             TEXT;
  v_contract_id       BIGINT;
BEGIN
  SELECT ra.user_id,
         ra.status,
         ra.assignment_id,
         sa.staff_id,
         ra.requested_start,
         ra.requested_end,
         l.rent,
         l.deposit,
         l.rules
    INTO v_user_id,
         v_status,
         v_assignment_id,
         v_assigned_staff_id,
         v_req_start,
         v_req_end,
         v_listing_rent,
         v_listing_deposit,
         v_listing_rules
  FROM rental_applications ra
  INNER JOIN listings l ON l.id = ra.listing_id
  LEFT JOIN staff_assignments sa ON sa.assignment_id = ra.assignment_id
  WHERE ra.id = p_application_id
  FOR UPDATE OF ra;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'APPLICATION_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT p_is_mod_or_admin AND v_assigned_staff_id IS DISTINCT FROM p_actor_user_id THEN
    RAISE EXCEPTION 'APPLICATION_ACCESS_DENIED:staff'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_status <> 'landlord_approved' THEN
    RAISE EXCEPTION 'INVALID_APPLICATION_TRANSITION:approve:%', v_status
      USING ERRCODE = 'P0001';
  END IF;

  v_start := COALESCE(p_planned_start, v_req_start);
  v_end   := COALESCE(p_planned_end, v_req_end);
  IF v_end <= v_start THEN
    RAISE EXCEPTION 'INVALID_CONTRACT_WINDOW'
      USING ERRCODE = 'P0001';
  END IF;

  v_rent    := COALESCE(p_agreed_rent, v_listing_rent);
  v_deposit := COALESCE(p_deposit_amount, v_listing_deposit);
  v_terms   := COALESCE(p_contract_terms, v_listing_rules, 'Standard residential lease agreement.');

  UPDATE rental_applications
  SET status = 'approved',
      note = COALESCE(p_note, note),
      updated_at = now()
  WHERE id = p_application_id;

  INSERT INTO contracts (
    status,
    rental_application_id,
    planned_start,
    planned_end,
    deposit_amount,
    agreed_rent,
    contract_terms
  )
  VALUES (
    'active',
    p_application_id,
    v_start,
    v_end,
    v_deposit,
    v_rent,
    v_terms
  )
  RETURNING id INTO v_contract_id;

  INSERT INTO contract_events (contract_id, event_type, actor_user_id, note)
  VALUES
    (v_contract_id, 'created', p_actor_user_id, NULL),
    (v_contract_id, 'approved', p_actor_user_id, p_note);

  IF v_assignment_id IS NOT NULL THEN
    PERFORM ops_complete_staff_assignment(v_assignment_id, p_actor_user_id, p_note);
  END IF;

  PERFORM rentals_cancel_open_viewing_for_application(
    p_application_id,
    p_actor_user_id,
    COALESCE(p_note, 'Rental application approved and contract created.')
  );

  RETURN QUERY SELECT v_user_id, v_contract_id;
END;
$$;

CREATE OR REPLACE FUNCTION rentals_assign_viewing(
  p_request_id         BIGINT,
  p_staff_id           BIGINT,
  p_assigned_by_mod_id BIGINT,
  p_actor_user_id      BIGINT,
  p_priority           assignment_priority DEFAULT 'normal',
  p_due_at             TIMESTAMPTZ DEFAULT NULL,
  p_notes              TEXT DEFAULT NULL
)
RETURNS TABLE(user_id BIGINT, listing_id BIGINT, assignment_id BIGINT)
LANGUAGE plpgsql
AS $$
DECLARE
  v_user_id       BIGINT;
  v_listing_id    BIGINT;
  v_status        viewing_request_status;
  v_assignment_id BIGINT;
BEGIN
  SELECT ra.user_id, ra.listing_id, vr.status, vr.assignment_id
    INTO v_user_id, v_listing_id, v_status, v_assignment_id
  FROM viewing_requests vr
  INNER JOIN rental_applications ra ON ra.id = vr.rental_application_id
  WHERE vr.id = p_request_id
  FOR UPDATE OF vr;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VIEWING_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_status <> 'landlord_approved' THEN
    RAISE EXCEPTION 'VIEWING_NOT_LANDLORD_APPROVED'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_assignment_id IS NOT NULL THEN
    RAISE EXCEPTION 'VIEWING_ALREADY_ASSIGNED'
      USING ERRCODE = 'P0001';
  END IF;

  v_assignment_id := ops_create_staff_assignment(
    p_staff_id,
    p_assigned_by_mod_id,
    p_actor_user_id,
    'viewing'::concern_type,
    COALESCE(p_priority, 'normal'),
    NULL,
    NULL,
    p_due_at,
    p_notes
  );

  UPDATE viewing_requests
  SET assignment_id = v_assignment_id,
      updated_at = now()
  WHERE id = p_request_id;

  RETURN QUERY SELECT v_user_id, v_listing_id, v_assignment_id;
END;
$$;

CREATE OR REPLACE FUNCTION rentals_close_viewing(
  p_request_id      BIGINT,
  p_actor_user_id   BIGINT,
  p_is_mod_or_admin BOOLEAN,
  p_action          TEXT,
  p_outcome         appointment_outcome DEFAULT NULL,
  p_note            TEXT DEFAULT NULL
)
RETURNS TABLE(user_id BIGINT, listing_id BIGINT, assignment_id BIGINT)
LANGUAGE plpgsql
AS $$
DECLARE
  v_user_id           BIGINT;
  v_listing_id        BIGINT;
  v_status            viewing_request_status;
  v_assignment_id     BIGINT;
  v_assigned_staff_id BIGINT;
  v_appt_request_id   BIGINT;
  v_appt_outcome      appointment_outcome;
BEGIN
  SELECT ra.user_id,
         ra.listing_id,
         vr.status,
         vr.assignment_id,
         sa.staff_id,
         va.request_id,
         va.outcome
    INTO v_user_id,
         v_listing_id,
         v_status,
         v_assignment_id,
         v_assigned_staff_id,
         v_appt_request_id,
         v_appt_outcome
  FROM viewing_requests vr
  INNER JOIN rental_applications ra ON ra.id = vr.rental_application_id
  LEFT JOIN staff_assignments sa ON sa.assignment_id = vr.assignment_id
  LEFT JOIN viewing_appointments va ON va.request_id = vr.id
  WHERE vr.id = p_request_id
  FOR UPDATE OF vr;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VIEWING_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_action = 'cancel' THEN
    IF v_user_id <> p_actor_user_id THEN
      RAISE EXCEPTION 'VIEWING_ACCESS_DENIED:cancel'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_status NOT IN ('pending', 'landlord_approved', 'approved') THEN
      RAISE EXCEPTION 'INVALID_VIEWING_TRANSITION:cancel:%', v_status
        USING ERRCODE = 'P0001';
    END IF;

    UPDATE viewing_requests
    SET status = 'cancelled',
        note = COALESCE(p_note, note),
        updated_at = now()
    WHERE id = p_request_id;

    IF v_appt_request_id IS NOT NULL AND v_appt_outcome IS NULL THEN
      UPDATE viewing_appointments
      SET outcome = 'cancelled',
          note = COALESCE(p_note, note),
          updated_at = now()
      WHERE request_id = p_request_id
        AND outcome IS NULL;
    END IF;

    IF v_assignment_id IS NOT NULL THEN
      PERFORM ops_cancel_staff_assignment(
        v_assignment_id,
        p_actor_user_id,
        COALESCE(p_note, 'Applicant cancelled viewing request.')
      );
    END IF;
  ELSIF p_action = 'staff_refuse' THEN
    IF NOT p_is_mod_or_admin AND v_assigned_staff_id IS DISTINCT FROM p_actor_user_id THEN
      RAISE EXCEPTION 'VIEWING_ACCESS_DENIED:staff'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_status <> 'landlord_approved' THEN
      RAISE EXCEPTION 'INVALID_VIEWING_TRANSITION:refuse:%', v_status
        USING ERRCODE = 'P0001';
    END IF;

    UPDATE viewing_requests
    SET status = 'refused',
        note = COALESCE(p_note, note),
        updated_at = now()
    WHERE id = p_request_id;

    IF v_assignment_id IS NOT NULL THEN
      PERFORM ops_cancel_staff_assignment(
        v_assignment_id,
        p_actor_user_id,
        COALESCE(p_note, 'Viewing request refused by staff.')
      );
    END IF;
  ELSIF p_action = 'outcome' THEN
    IF NOT p_is_mod_or_admin AND v_assigned_staff_id IS DISTINCT FROM p_actor_user_id THEN
      RAISE EXCEPTION 'VIEWING_ACCESS_DENIED:staff'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_status <> 'approved' THEN
      RAISE EXCEPTION 'INVALID_VIEWING_TRANSITION:outcome:%', v_status
        USING ERRCODE = 'P0001';
    END IF;

    IF v_appt_request_id IS NULL THEN
      RAISE EXCEPTION 'VIEWING_APPOINTMENT_NOT_FOUND'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_appt_outcome IS NOT NULL THEN
      RAISE EXCEPTION 'VIEWING_OUTCOME_ALREADY_RECORDED:%', v_appt_outcome
        USING ERRCODE = 'P0001';
    END IF;

    UPDATE viewing_appointments
    SET outcome = p_outcome,
        note = COALESCE(p_note, note),
        updated_at = now()
    WHERE request_id = p_request_id;

    IF p_outcome = 'cancelled' THEN
      UPDATE viewing_requests
      SET status = 'cancelled',
          note = COALESCE(p_note, note),
          updated_at = now()
      WHERE id = p_request_id;
    END IF;

    IF v_assignment_id IS NOT NULL THEN
      IF p_outcome = 'completed' THEN
        PERFORM ops_complete_staff_assignment(v_assignment_id, p_actor_user_id, p_note);
      ELSIF p_outcome = 'no_show' THEN
        PERFORM ops_complete_staff_assignment(
          v_assignment_id,
          p_actor_user_id,
          CASE WHEN p_note IS NOT NULL THEN 'Applicant no-show: ' || p_note ELSE 'Applicant no-show.' END
        );
      ELSE
        PERFORM ops_cancel_staff_assignment(
          v_assignment_id,
          p_actor_user_id,
          COALESCE(p_note, 'Viewing appointment cancelled.')
        );
      END IF;
    END IF;
  ELSE
    RAISE EXCEPTION 'INVALID_VIEWING_ACTION:%', p_action
      USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY SELECT v_user_id, v_listing_id, v_assignment_id;
END;
$$;
