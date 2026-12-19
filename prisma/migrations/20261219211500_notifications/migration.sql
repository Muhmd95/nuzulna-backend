-- Notifications platform table and enums (strict ER columns: no metadata JSONB)

CREATE TYPE notification_related_type AS ENUM (
  'rental_application',
  'viewing_request',
  'contract',
  'extension_request',
  'accommodation_proposal',
  'verification_request',
  'property_review',
  'person_review',
  'staff_assignment'
);

CREATE TYPE notification_type AS ENUM (
  'application_submitted',
  'application_withdrawn',
  'application_landlord_approved',
  'application_refused',
  'application_assigned',
  'viewing_requested',
  'viewing_cancelled',
  'viewing_landlord_approved',
  'viewing_refused',
  'viewing_assigned',
  'viewing_scheduled',
  'viewing_outcome_recorded',
  'contract_confirmed',
  'contract_completed',
  'review_unlocked',
  'contract_cancelled',
  'extension_submitted',
  'extension_withdrawn',
  'extension_landlord_approved',
  'extension_approved',
  'extension_refused',
  'extension_assigned',
  'proposal_created',
  'proposal_withdrawn',
  'verification_assigned',
  'verification_approved',
  'verification_rejected',
  'property_review_received',
  'person_review_received',
  'assignment_updated',
  'assignment_cancelled',
  'assignment_declined',
  'assignment_no_show'
);

CREATE TABLE notifications (
  notification_id   BIGINT                    GENERATED ALWAYS AS IDENTITY,
  user_id           BIGINT                    NOT NULL,
  notification_type notification_type         NOT NULL,
  title             VARCHAR(200)              NOT NULL,
  body              TEXT                      NOT NULL,
  related_type      notification_related_type,
  related_id        BIGINT,
  created_at        TIMESTAMPTZ               NOT NULL DEFAULT now(),
  read_at           TIMESTAMPTZ,

  CONSTRAINT pk_notifications PRIMARY KEY (notification_id),
  CONSTRAINT fk_notifications_user
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE,
  CONSTRAINT chk_notifications_title_non_empty
    CHECK (length(btrim(title)) > 0),
  CONSTRAINT chk_notifications_body_non_empty
    CHECK (length(btrim(body)) > 0),
  CONSTRAINT chk_notifications_related_pair
    CHECK ((related_type IS NULL) = (related_id IS NULL)),
  CONSTRAINT chk_notifications_related_id_positive
    CHECK (related_id IS NULL OR related_id > 0)
);

CREATE INDEX idx_notifications_user_created
  ON notifications (user_id, created_at DESC, notification_id DESC);

CREATE INDEX idx_notifications_user_unread
  ON notifications (user_id, created_at DESC, notification_id DESC)
  WHERE read_at IS NULL;

CREATE INDEX idx_notifications_user_type_created
  ON notifications (user_id, notification_type, created_at DESC, notification_id DESC);
