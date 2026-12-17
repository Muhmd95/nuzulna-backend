-- Keyset pagination indexes for contracts, extension_requests, and contract_events
CREATE INDEX idx_contracts_created_keyset
  ON contracts (created_at DESC, id DESC);

CREATE INDEX idx_contracts_status_created
  ON contracts (status, created_at DESC, id DESC);

CREATE INDEX idx_extension_requests_created_keyset
  ON extension_requests (created_at DESC, request_id DESC);

CREATE INDEX idx_extension_requests_status_created
  ON extension_requests (status, created_at DESC, request_id DESC);

DROP INDEX IF EXISTS idx_contract_events_contract_time;
CREATE INDEX idx_contract_events_contract_time
  ON contract_events (contract_id, event_time DESC, event_id DESC);

-- Atomic PostgreSQL lifecycle functions for rentals/contracts and rentals/extensions

CREATE OR REPLACE FUNCTION rentals_transition_contract(
  p_contract_id             BIGINT,
  p_target_status           contract_status,
  p_actor_user_id           BIGINT,
  p_note                    TEXT DEFAULT NULL,
  p_extension_cancel_reason TEXT DEFAULT 'Contract ended.'
)
RETURNS TABLE(tenant_user_id BIGINT, cancelled_extensions_count INT)
LANGUAGE plpgsql
AS $$
DECLARE
  v_status          contract_status;
  v_tenant_user_id  BIGINT;
  v_ext             RECORD;
  v_ext_note        TEXT;
  v_cancelled_count INT := 0;
BEGIN
  SELECT c.status, ra.user_id
    INTO v_status, v_tenant_user_id
  FROM contracts c
  INNER JOIN rental_applications ra ON ra.id = c.rental_application_id
  WHERE c.id = p_contract_id
  FOR UPDATE OF c;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONTRACT_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_status <> 'active' THEN
    RAISE EXCEPTION 'CONTRACT_NOT_ACTIVE:%:%', p_target_status, v_status
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE contracts
  SET status = p_target_status,
      updated_at = now()
  WHERE id = p_contract_id;

  v_ext_note := format('Automatically refused because contract was %s.', p_target_status);

  FOR v_ext IN
    SELECT er.request_id, er.assignment_id
    FROM extension_requests er
    WHERE er.contract_id = p_contract_id
      AND er.status IN ('pending', 'landlord_approved')
    FOR UPDATE OF er
  LOOP
    UPDATE extension_requests
    SET status = 'refused',
        note = v_ext_note,
        updated_at = now()
    WHERE request_id = v_ext.request_id;

    INSERT INTO contract_events (contract_id, event_type, actor_user_id, note)
    VALUES (
      p_contract_id,
      'extension_refused',
      p_actor_user_id,
      format('Extension request #%s refused: %s', v_ext.request_id, v_ext_note)
    );

    IF v_ext.assignment_id IS NOT NULL THEN
      PERFORM ops_cancel_staff_assignment(
        v_ext.assignment_id,
        p_actor_user_id,
        COALESCE(p_extension_cancel_reason, 'Contract ended.')
      );
      v_cancelled_count := v_cancelled_count + 1;
    END IF;
  END LOOP;

  INSERT INTO contract_events (contract_id, event_type, actor_user_id, note)
  VALUES (
    p_contract_id,
    p_target_status::text::contract_event_type,
    p_actor_user_id,
    p_note
  );

  RETURN QUERY SELECT v_tenant_user_id, v_cancelled_count;
END;
$$;

CREATE OR REPLACE FUNCTION rentals_assign_extension(
  p_request_id         BIGINT,
  p_staff_id           BIGINT,
  p_assigned_by_mod_id BIGINT,
  p_actor_user_id      BIGINT,
  p_priority           assignment_priority DEFAULT 'normal',
  p_due_at             TIMESTAMPTZ DEFAULT NULL,
  p_notes              TEXT DEFAULT NULL
)
RETURNS TABLE(tenant_user_id BIGINT, assignment_id BIGINT)
LANGUAGE plpgsql
AS $$
DECLARE
  v_tenant_user_id BIGINT;
  v_status         extension_request_status;
  v_assignment_id  BIGINT;
BEGIN
  SELECT ra.user_id, er.status, er.assignment_id
    INTO v_tenant_user_id, v_status, v_assignment_id
  FROM extension_requests er
  INNER JOIN contracts c ON c.id = er.contract_id
  INNER JOIN rental_applications ra ON ra.id = c.rental_application_id
  WHERE er.request_id = p_request_id
  FOR UPDATE OF er;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXTENSION_REQUEST_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_status <> 'landlord_approved' THEN
    RAISE EXCEPTION 'EXTENSION_NOT_LANDLORD_APPROVED'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_assignment_id IS NOT NULL THEN
    RAISE EXCEPTION 'EXTENSION_ALREADY_ASSIGNED'
      USING ERRCODE = 'P0001';
  END IF;

  v_assignment_id := ops_create_staff_assignment(
    p_staff_id,
    p_assigned_by_mod_id,
    p_actor_user_id,
    'extension'::concern_type,
    COALESCE(p_priority, 'normal'),
    NULL,
    NULL,
    p_due_at,
    p_notes
  );

  UPDATE extension_requests
  SET assignment_id = v_assignment_id,
      updated_at = now()
  WHERE request_id = p_request_id;

  RETURN QUERY SELECT v_tenant_user_id, v_assignment_id;
END;
$$;

CREATE OR REPLACE FUNCTION rentals_close_extension(
  p_request_id      BIGINT,
  p_actor_user_id   BIGINT,
  p_is_mod_or_admin BOOLEAN,
  p_action          TEXT,
  p_note            TEXT DEFAULT NULL
)
RETURNS TABLE(tenant_user_id BIGINT, contract_id BIGINT, assignment_id BIGINT)
LANGUAGE plpgsql
AS $$
DECLARE
  v_tenant_user_id    BIGINT;
  v_contract_id       BIGINT;
  v_status            extension_request_status;
  v_assignment_id     BIGINT;
  v_assigned_staff_id BIGINT;
  v_reason            TEXT;
BEGIN
  SELECT ra.user_id, er.contract_id, er.status, er.assignment_id, sa.staff_id
    INTO v_tenant_user_id, v_contract_id, v_status, v_assignment_id, v_assigned_staff_id
  FROM extension_requests er
  INNER JOIN contracts c ON c.id = er.contract_id
  INNER JOIN rental_applications ra ON ra.id = c.rental_application_id
  LEFT JOIN staff_assignments sa ON sa.assignment_id = er.assignment_id
  WHERE er.request_id = p_request_id
  FOR UPDATE OF er;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXTENSION_REQUEST_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_action = 'withdraw' THEN
    IF v_tenant_user_id <> p_actor_user_id THEN
      RAISE EXCEPTION 'EXTENSION_ACCESS_DENIED:withdraw'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_status NOT IN ('pending', 'landlord_approved') THEN
      RAISE EXCEPTION 'INVALID_EXTENSION_TRANSITION:withdraw:%', v_status
        USING ERRCODE = 'P0001';
    END IF;

    UPDATE extension_requests
    SET status = 'withdrawn',
        note = COALESCE(p_note, note),
        updated_at = now()
    WHERE request_id = p_request_id;

    v_reason := COALESCE(p_note, 'Tenant withdrew extension request.');
  ELSIF p_action = 'staff_refuse' THEN
    IF NOT p_is_mod_or_admin AND v_assigned_staff_id IS DISTINCT FROM p_actor_user_id THEN
      RAISE EXCEPTION 'EXTENSION_ACCESS_DENIED:staff'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_status <> 'landlord_approved' THEN
      RAISE EXCEPTION 'INVALID_EXTENSION_TRANSITION:refuse:%', v_status
        USING ERRCODE = 'P0001';
    END IF;

    UPDATE extension_requests
    SET status = 'refused',
        note = COALESCE(p_note, note),
        updated_at = now()
    WHERE request_id = p_request_id;

    INSERT INTO contract_events (contract_id, event_type, actor_user_id, note)
    VALUES (
      v_contract_id,
      'extension_refused',
      p_actor_user_id,
      COALESCE(p_note, format('Extension request #%s refused during final review.', p_request_id))
    );

    v_reason := COALESCE(p_note, 'Extension request refused during final review.');
  ELSE
    RAISE EXCEPTION 'INVALID_EXTENSION_ACTION:%', p_action
      USING ERRCODE = 'P0001';
  END IF;

  IF v_assignment_id IS NOT NULL THEN
    PERFORM ops_cancel_staff_assignment(v_assignment_id, p_actor_user_id, v_reason);
  END IF;

  RETURN QUERY SELECT v_tenant_user_id, v_contract_id, v_assignment_id;
END;
$$;

CREATE OR REPLACE FUNCTION rentals_approve_extension(
  p_request_id      BIGINT,
  p_actor_user_id   BIGINT,
  p_is_mod_or_admin BOOLEAN,
  p_note            TEXT DEFAULT NULL
)
RETURNS TABLE(tenant_user_id BIGINT, contract_id BIGINT)
LANGUAGE plpgsql
AS $$
DECLARE
  v_tenant_user_id    BIGINT;
  v_contract_id       BIGINT;
  v_status            extension_request_status;
  v_requested_end     TIMESTAMPTZ;
  v_assignment_id     BIGINT;
  v_assigned_staff_id BIGINT;
  v_contract_status   contract_status;
  v_planned_end       TIMESTAMPTZ;
BEGIN
  SELECT ra.user_id,
         er.contract_id,
         er.status,
         er.requested_end,
         er.assignment_id,
         sa.staff_id,
         c.status,
         c.planned_end
    INTO v_tenant_user_id,
         v_contract_id,
         v_status,
         v_requested_end,
         v_assignment_id,
         v_assigned_staff_id,
         v_contract_status,
         v_planned_end
  FROM extension_requests er
  INNER JOIN contracts c ON c.id = er.contract_id
  INNER JOIN rental_applications ra ON ra.id = c.rental_application_id
  LEFT JOIN staff_assignments sa ON sa.assignment_id = er.assignment_id
  WHERE er.request_id = p_request_id
  FOR UPDATE OF er, c;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXTENSION_REQUEST_NOT_FOUND'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT p_is_mod_or_admin AND v_assigned_staff_id IS DISTINCT FROM p_actor_user_id THEN
    RAISE EXCEPTION 'EXTENSION_ACCESS_DENIED:staff'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_status <> 'landlord_approved' THEN
    RAISE EXCEPTION 'INVALID_EXTENSION_TRANSITION:approve:%', v_status
      USING ERRCODE = 'P0001';
  END IF;

  IF v_contract_status <> 'active' THEN
    RAISE EXCEPTION 'CONTRACT_NOT_ACTIVE'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_requested_end <= v_planned_end THEN
    RAISE EXCEPTION 'INVALID_EXTENSION_END'
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE extension_requests
  SET status = 'approved',
      note = COALESCE(p_note, note),
      updated_at = now()
  WHERE request_id = p_request_id;

  UPDATE contracts
  SET planned_end = v_requested_end,
      updated_at = now()
  WHERE id = v_contract_id;

  INSERT INTO contract_events (contract_id, event_type, actor_user_id, note)
  VALUES (
    v_contract_id,
    'extension_approved',
    p_actor_user_id,
    COALESCE(p_note, format('Extension request #%s approved.', p_request_id))
  );

  IF v_assignment_id IS NOT NULL THEN
    PERFORM ops_complete_staff_assignment(v_assignment_id, p_actor_user_id, p_note);
  END IF;

  RETURN QUERY SELECT v_tenant_user_id, v_contract_id;
END;
$$;
