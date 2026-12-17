-- Keyset pagination and target-user indexes for property_reviews and person_reviews
CREATE INDEX idx_property_reviews_created_keyset
  ON property_reviews (created_at DESC, review_id DESC);

CREATE INDEX idx_person_reviews_created_keyset
  ON person_reviews (created_at DESC, review_id DESC);

CREATE INDEX idx_person_reviews_target_created
  ON person_reviews (reviewed_user_id, created_at DESC, review_id DESC);

-- Maintain apartments.rating from property_reviews (NULL when 0 reviews remain)
CREATE OR REPLACE FUNCTION sync_apartment_rating_from_property_reviews()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_old_contract_id  BIGINT := NULL;
  v_new_contract_id  BIGINT := NULL;
  v_old_apartment_id BIGINT := NULL;
  v_new_apartment_id BIGINT := NULL;
  v_apartment_id     BIGINT;
  v_avg_rating       NUMERIC(3, 2);
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old_contract_id := OLD.contract_id;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new_contract_id := NEW.contract_id;
  END IF;

  IF v_old_contract_id IS NOT NULL THEN
    SELECT l.apartment_id
      INTO v_old_apartment_id
    FROM contracts c
    INNER JOIN rental_applications ra ON ra.id = c.rental_application_id
    INNER JOIN listings l ON l.id = ra.listing_id
    WHERE c.id = v_old_contract_id;
  END IF;

  IF v_new_contract_id IS NOT NULL THEN
    IF v_new_contract_id = v_old_contract_id THEN
      v_new_apartment_id := v_old_apartment_id;
    ELSE
      SELECT l.apartment_id
        INTO v_new_apartment_id
      FROM contracts c
      INNER JOIN rental_applications ra ON ra.id = c.rental_application_id
      INNER JOIN listings l ON l.id = ra.listing_id
      WHERE c.id = v_new_contract_id;
    END IF;
  END IF;

  FOR v_apartment_id IN
    SELECT DISTINCT apt_id
    FROM (VALUES (v_old_apartment_id), (v_new_apartment_id)) AS t(apt_id)
    WHERE apt_id IS NOT NULL
    ORDER BY apt_id
  LOOP
    PERFORM 1
    FROM apartments a
    WHERE a.id = v_apartment_id
    FOR UPDATE;

    IF FOUND THEN
      SELECT ROUND(AVG(pr.rating)::numeric, 2)
        INTO v_avg_rating
      FROM property_reviews pr
      INNER JOIN contracts c ON c.id = pr.contract_id
      INNER JOIN rental_applications ra ON ra.id = c.rental_application_id
      INNER JOIN listings l ON l.id = ra.listing_id
      WHERE l.apartment_id = v_apartment_id;

      UPDATE apartments
      SET rating = v_avg_rating,
          updated_at = now()
      WHERE id = v_apartment_id;
    END IF;
  END LOOP;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_property_reviews_sync_apartment_rating ON property_reviews;
CREATE TRIGGER trg_property_reviews_sync_apartment_rating
  AFTER INSERT OR UPDATE OF rating, contract_id OR DELETE ON property_reviews
  FOR EACH ROW
  EXECUTE FUNCTION sync_apartment_rating_from_property_reviews();

-- Maintain profiles.rating_value from person_reviews (NULL when 0 reviews remain)
CREATE OR REPLACE FUNCTION sync_profile_rating_from_person_reviews()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_old_user_id BIGINT := NULL;
  v_new_user_id BIGINT := NULL;
  v_user_id     BIGINT;
  v_avg_rating  NUMERIC(3, 2);
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old_user_id := OLD.reviewed_user_id;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new_user_id := NEW.reviewed_user_id;
  END IF;

  FOR v_user_id IN
    SELECT DISTINCT uid
    FROM (VALUES (v_old_user_id), (v_new_user_id)) AS t(uid)
    WHERE uid IS NOT NULL
    ORDER BY uid
  LOOP
    PERFORM 1
    FROM profiles p
    WHERE p.user_id = v_user_id
    FOR UPDATE;

    IF FOUND THEN
      SELECT ROUND(AVG(pr.rating)::numeric, 2)
        INTO v_avg_rating
      FROM person_reviews pr
      WHERE pr.reviewed_user_id = v_user_id;

      UPDATE profiles
      SET rating_value = v_avg_rating,
          updated_at = now()
      WHERE user_id = v_user_id;
    END IF;
  END LOOP;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_person_reviews_sync_profile_rating ON person_reviews;
CREATE TRIGGER trg_person_reviews_sync_profile_rating
  AFTER INSERT OR UPDATE OF rating, reviewed_user_id OR DELETE ON person_reviews
  FOR EACH ROW
  EXECUTE FUNCTION sync_profile_rating_from_person_reviews();
