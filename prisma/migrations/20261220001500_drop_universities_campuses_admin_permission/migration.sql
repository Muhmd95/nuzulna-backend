-- Drop unused legacy tables and enum.
-- Verified: 0 rows, 0 external foreign keys, 0 views/functions, 0 src/ references.
-- admins.permissions was already dropped in 20261127000010_normalize_schema.

DROP TABLE campuses;
DROP TABLE universities;
DROP TYPE admin_permission;
