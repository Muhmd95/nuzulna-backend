ALTER TABLE profiles
  ADD COLUMN public_id TEXT,
  DROP COLUMN IF EXISTS additional_info;