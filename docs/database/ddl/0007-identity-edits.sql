ALTER TABLE landlords
ADD COLUMN updated_at TIMESTAMP DEFAULT now() NOT NULL;

ALTER TABLE landlords
ADD COLUMN created_at TIMESTAMP DEFAULT now() NOT NULL;

CREATE TRIGGER trg_landlords_updated_at
  BEFORE UPDATE ON landlords
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE staff
ADD COLUMN updated_at TIMESTAMP DEFAULT now() NOT NULL;
CREATE TRIGGER trg_staff_updated_at
  BEFORE UPDATE ON staff
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE moderators
ADD COLUMN updated_at TIMESTAMP DEFAULT now() NOT NULL;
CREATE TRIGGER trg_moderators_updated_at
  BEFORE UPDATE ON moderators
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE admins
ADD COLUMN updated_at TIMESTAMP DEFAULT now() NOT NULL;
CREATE TRIGGER trg_admins_updated_at
  BEFORE UPDATE ON admins
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
