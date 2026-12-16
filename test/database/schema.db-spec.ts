import { inRollbackTransaction } from './support/db.js';

const EXPECTED_MIGRATIONS = [
  '20261123000001_identity',
  '20261123000002_properties',
  '20261123000003_operations',
  '20261123000004_rentals',
  '20261123000005_reviews',
  '20261123000006_viewings',
  '20261126000007_identity_edits',
  '20261126000008_verification_split',
  '20261126000009_flat_reviews',
  '20261127000010_normalize_schema',
  '20261128000011_subtype_pk_user_id',
  '20261202000012_verification_token_indexes',
  '20261205000013_users_national_id_not_null',
  '20261205000014_profiles_edit',
  '20261205000015_profiles_picture_public_id',
  '20261205000016_profiles_activation',
  '20261205000017_profiles_living_preferences',
  '20261205152752_added_public_id_to_apartment_photos',
  '20261210000018_operations_foundation',
  '20261211000019_move_phone_number_to_profiles',
  '20261211151414_listings_indexes_and_uniqueness',
  '20261211203000_verification_indexes_and_uniqueness',
  '20261212171500_discovery_posts_and_proposals',
  '20261212224500_remove_student_and_proposal_rent',
  '20261216213000_rentals_foundation',
  '20261216225500_viewings_in_rentals',
];

const EXPECTED_TABLES = [
  'accommodation_proposals',
  'admins',
  'amenities',
  'apartment_amenities',
  'apartment_photos',
  'apartment_verifications',
  'apartments',
  'assignment_events',
  'campuses',
  'contract_events',
  'contracts',
  'extension_requests',
  'housing_wanted_posts',
  'landlords',
  'listings',
  'moderators',
  'oauth_accounts',
  'person_reviews',
  'profile_languages',
  'profiles',
  'property_reviews',
  'rental_applications',
  'rooms',
  'staff',
  'staff_assignments',
  'universities',
  'user_credentials',
  'user_sessions',
  'users',
  'verification_requests',
  'verification_tokens',
  'viewing_appointments',
  'viewing_requests',
];

const EXPECTED_ENUMS = [
  'account_status',
  'admin_permission',
  'appointment_outcome',
  'assignment_event_type',
  'assignment_priority',
  'assignment_work_status',
  'auth_provider',
  'concern_type',
  'contract_event_type',
  'contract_status',
  'extension_request_status',
  'gender_type',
  'housing_post_status',
  'landlord_owner_type',
  'languages',
  'listing_status',
  'payment_frequency',
  'proposal_status',
  'rental_application_status',
  'rental_mode',
  'staff_status',
  'staff_type',
  'user_role_type',
  'verification_purpose',
  'verification_request_status',
  'verification_result',
  'viewing_request_status',
];

describe('database schema', () => {
  it('applies every migration in the intended order', async () => {
    const rows = await inRollbackTransaction(async (db) => {
      const result = await db.query<{
        migration_name: string;
        finished_at: Date | null;
        rolled_back_at: Date | null;
      }>(
        `SELECT migration_name, finished_at, rolled_back_at
         FROM _prisma_migrations
         ORDER BY migration_name`,
      );
      return result.rows;
    });

    expect(rows.map((row) => row.migration_name)).toEqual(EXPECTED_MIGRATIONS);
    for (const row of rows) {
      expect(row.finished_at).not.toBeNull();
      expect(row.rolled_back_at).toBeNull();
    }
  });

  it('creates every expected table', async () => {
    const names = await inRollbackTransaction(async (db) => {
      const result = await db.query<{ table_name: string }>(
        `SELECT table_name
         FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         ORDER BY table_name`,
      );
      return result.rows
        .map((row) => row.table_name)
        .filter((name) => name !== '_prisma_migrations');
    });

    expect(names).toEqual(EXPECTED_TABLES);
  });

  it('creates every expected enum type', async () => {
    const names = await inRollbackTransaction(async (db) => {
      const result = await db.query<{ typname: string }>(
        `SELECT typname FROM pg_type WHERE typtype = 'e' ORDER BY typname`,
      );
      return result.rows.map((row) => row.typname);
    });

    expect(names).toEqual(EXPECTED_ENUMS);
  });

  it('enables only the citext extension', async () => {
    const names = await inRollbackTransaction(async (db) => {
      const result = await db.query<{ extname: string }>(
        `SELECT extname FROM pg_extension ORDER BY extname`,
      );
      return result.rows.map((row) => row.extname);
    });

    expect(names).toContain('citext');
    expect(names).not.toContain('postgis');
  });
});
