import {
  expectSqlError,
  firstRow,
  inRollbackTransaction,
  unique,
  uniqueNationalId,
} from './support/db.js';
import { createContractGraph } from './support/fixtures.js';

describe('review tables', () => {
  it('stores a property review and reads it back through its contract', async () => {
    const row = await inRollbackTransaction(async (db) => {
      const graph = await createContractGraph(db);

      const review = firstRow(
        await db.query<{ review_id: string }>(
          `INSERT INTO reviews (reviewer_id, rating, comment)
           VALUES ($1, 4.5, 'Great stay')
           RETURNING review_id::text`,
          [graph.applicantUserId],
        ),
      );

      await db.query(
        `INSERT INTO property_reviews
           (review_id, contract_id, condition_rating, accuracy_rating,
            cleanliness_rating, noise_rating)
         VALUES ($1, $2, 5, 4, 4, 3)`,
        [review.review_id, graph.contractId],
      );

      return firstRow(
        await db.query<{
          reviewer_id: string;
          rating: string;
          contract_id: string;
          condition_rating: number;
        }>(
          `SELECT rv.reviewer_id::text, rv.rating::text,
                  pr.contract_id::text, pr.condition_rating
           FROM property_reviews pr
           JOIN reviews rv ON rv.review_id = pr.review_id
           WHERE pr.review_id = $1`,
          [review.review_id],
        ),
      );
    });

    expect(row.reviewer_id).toMatch(/^\d+$/);
    expect(row.rating).toBe('4.5');
    expect(row.condition_rating).toBe(5);
  });

  it('allows only one property review per contract', async () => {
    await inRollbackTransaction(async (db) => {
      const graph = await createContractGraph(db);

      const first = firstRow(
        await db.query<{ review_id: string }>(
          `INSERT INTO reviews (reviewer_id, rating)
           VALUES ($1, 4.0) RETURNING review_id::text`,
          [graph.applicantUserId],
        ),
      );
      await db.query(
        `INSERT INTO property_reviews (review_id, contract_id) VALUES ($1, $2)`,
        [first.review_id, graph.contractId],
      );

      const second = firstRow(
        await db.query<{ review_id: string }>(
          `INSERT INTO reviews (reviewer_id, rating)
           VALUES ($1, 3.0) RETURNING review_id::text`,
          [graph.applicantUserId],
        ),
      );

      await expectSqlError(
        db,
        '23505',
        `INSERT INTO property_reviews (review_id, contract_id) VALUES ($1, $2)`,
        [second.review_id, graph.contractId],
      );
    });
  });

  it('allows only one person review per reviewed user and contract', async () => {
    await inRollbackTransaction(async (db) => {
      const graph = await createContractGraph(db);
      const suffix = unique('reviewed');
      const reviewed = firstRow(
        await db.query<{ user_id: string }>(
          `INSERT INTO users (user_name, email, national_id) VALUES ($1, $2, $3)
           RETURNING user_id::text`,
          [suffix, `${suffix}@example.test`, uniqueNationalId()],
        ),
      );

      const first = firstRow(
        await db.query<{ review_id: string }>(
          `INSERT INTO reviews (reviewer_id, rating)
           VALUES ($1, 4.0) RETURNING review_id::text`,
          [graph.applicantUserId],
        ),
      );
      await db.query(
        `INSERT INTO person_reviews
           (review_id, reviewed_user_id, contract_id, communication_rating)
         VALUES ($1, $2, $3, 4)`,
        [first.review_id, reviewed.user_id, graph.contractId],
      );

      const second = firstRow(
        await db.query<{ review_id: string }>(
          `INSERT INTO reviews (reviewer_id, rating)
           VALUES ($1, 5.0) RETURNING review_id::text`,
          [graph.applicantUserId],
        ),
      );

      await expectSqlError(
        db,
        '23505',
        `INSERT INTO person_reviews
           (review_id, reviewed_user_id, contract_id, communication_rating)
         VALUES ($1, $2, $3, 5)`,
        [second.review_id, reviewed.user_id, graph.contractId],
      );
    });
  });

  it('rejects ratings outside the 1.0 - 5.0 range', async () => {
    await inRollbackTransaction(async (db) => {
      const graph = await createContractGraph(db);

      await expectSqlError(
        db,
        '23514',
        `INSERT INTO reviews (reviewer_id, rating) VALUES ($1, 6.0)`,
        [graph.applicantUserId],
      );
    });
  });

  it('reassigns reviews to the sentinel when the reviewer is deleted', async () => {
    const row = await inRollbackTransaction(async (db) => {
      const suffix = unique('deleted_reviewer');
      const reviewer = firstRow(
        await db.query<{ user_id: string }>(
          `INSERT INTO users (user_name, email, national_id) VALUES ($1, $2, $3)
           RETURNING user_id::text`,
          [suffix, `${suffix}@example.test`, uniqueNationalId()],
        ),
      );

      const review = firstRow(
        await db.query<{ review_id: string }>(
          `INSERT INTO reviews (reviewer_id, rating)
           VALUES ($1, 4.0) RETURNING review_id::text`,
          [reviewer.user_id],
        ),
      );

      await db.query(`DELETE FROM users WHERE user_id = $1`, [
        reviewer.user_id,
      ]);

      return firstRow(
        await db.query<{ reviewer_id: string; user_name: string }>(
          `SELECT rv.reviewer_id::text, u.user_name
           FROM reviews rv
           JOIN users u ON u.user_id = rv.reviewer_id
           WHERE rv.review_id = $1`,
          [review.review_id],
        ),
      );
    });

    expect(row).toEqual({ reviewer_id: '-1', user_name: 'deleted_user' });
  });
});
