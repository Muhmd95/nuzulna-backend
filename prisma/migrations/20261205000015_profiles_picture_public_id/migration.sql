-- The column added in 20261205000014 stores the Cloudinary asset key for the
-- profile picture. Rename it so it is not confused with a public profile ID.
ALTER TABLE profiles
  RENAME COLUMN public_id TO profile_picture_public_id;
