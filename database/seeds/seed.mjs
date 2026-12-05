import 'dotenv/config';
import { Client } from 'pg';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    'DATABASE_URL is not set. Copy .env.example to .env and use your PostgreSQL/Neon connection string.',
  );
}

const client = new Client({ connectionString });

await client.connect();
try {
  const result = await client.query(
    `INSERT INTO users (user_id, user_name, email, national_id, role_type, account_status)
     OVERRIDING SYSTEM VALUE
     VALUES (-1, 'deleted_user', 'deleted@nuzulna.invalid', '20001018800011', 'standard', 'deactivated')
     ON CONFLICT (user_id) DO NOTHING`,
  );

  console.log(
    result.rowCount === 1
      ? 'Seed: created the deleted-user sentinel (users.user_id = -1).'
      : 'Seed: deleted-user sentinel already present.',
  );
} finally {
  await client.end();
}
