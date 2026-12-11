-- Partial unique index preventing multiple open (pending/assigned) verification requests per apartment,
-- and keyset/filter indexes for moderation queue and apartment verification request lookups.

CREATE UNIQUE INDEX uq_verification_requests_open_apartment
  ON verification_requests (apartment_id)
  WHERE status IN ('pending', 'assigned');

CREATE INDEX idx_verification_requests_created_keyset
  ON verification_requests (created_at DESC, id DESC);

CREATE INDEX idx_verification_requests_status_created
  ON verification_requests (status, created_at DESC, id DESC);

CREATE INDEX idx_verification_requests_apartment_created
  ON verification_requests (apartment_id, created_at DESC, id DESC);
