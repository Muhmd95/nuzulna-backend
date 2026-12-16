-- Sync user_credentials on new session creation (replaces app-level $transaction + updateMany)
CREATE OR REPLACE FUNCTION fn_sync_credentials_on_session_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE user_credentials
  SET
    last_login_at = NEW.created_at,
    failed_attempts = 0,
    locked_until = NULL,
    updated_at = NOW()
  WHERE user_id = NEW.user_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_sessions_sync_login_credentials ON user_sessions;
CREATE TRIGGER trg_user_sessions_sync_login_credentials
  AFTER INSERT ON user_sessions
  FOR EACH ROW
  EXECUTE FUNCTION fn_sync_credentials_on_session_insert();

-- Revoke active user_sessions whenever password_hash changes on user_credentials
CREATE OR REPLACE FUNCTION fn_revoke_sessions_on_password_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.password_hash IS DISTINCT FROM OLD.password_hash THEN
    UPDATE user_sessions
    SET revoked_at = COALESCE(NEW.password_changed_at, NOW())
    WHERE user_id = NEW.user_id
      AND revoked_at IS NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_credentials_revoke_sessions_on_password_change ON user_credentials;
CREATE TRIGGER trg_user_credentials_revoke_sessions_on_password_change
  AFTER UPDATE OF password_hash ON user_credentials
  FOR EACH ROW
  EXECUTE FUNCTION fn_revoke_sessions_on_password_change();
