-- Living preferences are a fixed set of known attributes, so they are real
-- columns instead of an open JSONB document.
--
-- All three are nullable on purpose: NULL = not answered, false = answered
-- "not okay". Collapsing those two into a default `false` would claim a refusal
-- the user never made and silently exclude them from housemate matching.
ALTER TABLE profiles
  ADD COLUMN ok_with_smoking boolean default NULL,
  ADD COLUMN ok_with_pets boolean default NULL,
  ADD COLUMN ok_with_guests boolean default NULL,
  ADD COLUMN ok_with_late_hours boolean default NULL;

COMMENT ON COLUMN profiles.ok_with_smoking IS
  'Living preference: true = okay with smoking indoors, false = not okay, NULL = not answered';

COMMENT ON COLUMN profiles.ok_with_pets IS
  'Living preference: true = okay with pets in the apartment, false = not okay, NULL = not answered';

COMMENT ON COLUMN profiles.ok_with_guests IS
  'Living preference: true = okay with frequent visitors, false = not okay, NULL = not answered';

COMMENT ON COLUMN profiles.ok_with_late_hours IS
  'Living preference: true = okay with late hours, false = not okay, NULL = not answered';

