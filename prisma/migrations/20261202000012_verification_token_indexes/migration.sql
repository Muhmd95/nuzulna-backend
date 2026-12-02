-- Partial indexes covering verification_tokens lookups in consumeVerificationTokenInTx
-- when user_id is not known upfront (email OTP verification and password reset).

CREATE INDEX idx_verification_tokens_pending_email
  ON verification_tokens (target_email, purpose, created_at DESC)
  WHERE consumed_at IS NULL;

CREATE INDEX idx_verification_tokens_pending_code_hash
  ON verification_tokens (code_hash, purpose)
  WHERE consumed_at IS NULL;
