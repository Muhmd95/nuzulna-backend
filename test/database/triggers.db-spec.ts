import {
  createClient,
  firstRow,
  inRollbackTransaction,
  sleep,
  unique,
} from './support/db.js';

// `set_updated_at()` calls now(), which is the transaction start time. To prove
// it fires, the insert and the update must be separate transactions, so this
// test intentionally commits a single amenity and removes it in `finally`.
describe('updated_at triggers', () => {
  it('bumps updated_at on a later transaction', async () => {
    const db = createClient();
    await db.connect();

    const suffix = unique('trigger_amenity');
    let amenityId: string | undefined;

    try {
      const inserted = firstRow(
        await db.query<{ id: string; created_at: Date; updated_at: Date }>(
          `INSERT INTO amenities (name) VALUES ($1)
           RETURNING id::text, created_at, updated_at`,
          [suffix],
        ),
      );
      amenityId = inserted.id;

      await sleep(25);
      await db.query(
        `UPDATE amenities SET category = 'comfort' WHERE id = $1`,
        [amenityId],
      );

      const updated = firstRow(
        await db.query<{ category: string; updated_at: Date }>(
          `SELECT category, updated_at FROM amenities WHERE id = $1`,
          [amenityId],
        ),
      );

      expect(updated.category).toBe('comfort');
      expect(updated.updated_at.getTime()).toBeGreaterThan(
        inserted.updated_at.getTime(),
      );
    } finally {
      if (amenityId) {
        await db.query(`DELETE FROM amenities WHERE id = $1`, [amenityId]);
      }
      await db.end();
    }
  });

  it('installs an updated_at trigger on every table that declares updated_at', async () => {
    const result = await inRollbackTransaction(async (db) => {
      const columns = await db.query<{ table_name: string }>(
        `SELECT table_name
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND column_name = 'updated_at'
           AND table_name <> '_prisma_migrations'
         ORDER BY table_name`,
      );
      const triggers = await db.query<{ event_object_table: string }>(
        `SELECT event_object_table
         FROM information_schema.triggers
         WHERE trigger_schema = 'public'
           AND trigger_name LIKE 'trg_%_updated_at'
         ORDER BY event_object_table`,
      );

      return {
        withUpdatedAt: columns.rows.map((row) => row.table_name),
        withTrigger: triggers.rows.map((row) => row.event_object_table),
      };
    });

    expect(result.withUpdatedAt.length).toBeGreaterThan(0);
    for (const table of result.withUpdatedAt) {
      expect(result.withTrigger).toContain(table);
    }
  });
});
