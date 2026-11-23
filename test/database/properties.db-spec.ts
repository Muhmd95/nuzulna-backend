import {
  expectSqlError,
  firstRow,
  inRollbackTransaction,
  unique,
} from './support/db.js';
import { createListingGraph } from './support/fixtures.js';

describe('property inventory tables', () => {
  it('creates a landlord-owned apartment, room and listing and reads them back', async () => {
    const row = await inRollbackTransaction(async (db) => {
      const graph = await createListingGraph(db);

      return firstRow(
        await db.query<{
          city: string;
          total_area_m2: string;
          rent: string;
          title: string;
          rental_mode: string;
          room_number: number | null;
        }>(
          `SELECT a.city, a.total_area_m2::text, r.rent::text,
                  l.title, l.rental_mode::text, l.room_number
           FROM apartments a
           JOIN rooms r
             ON r.apartment_id = a.id AND r.room_number = $2
           JOIN listings l
             ON l.apartment_id = a.id AND l.id = $3
           WHERE a.id = $1`,
          [graph.apartmentId, graph.roomNumber, graph.listingId],
        ),
      );
    });

    expect(row.city).toBe('Amman');
    expect(row.total_area_m2).toBe('100.00');
    expect(row.rent).toBe('300.00');
    expect(row.rental_mode).toBe('whole');
    expect(row.room_number).toBeNull();
    expect(row.title).toMatch(/^landlord_/);
  });

  it('enforces rental_mode / room_number consistency', async () => {
    await inRollbackTransaction(async (db) => {
      const graph = await createListingGraph(db);

      await expectSqlError(
        db,
        '23514',
        `INSERT INTO listings
           (apartment_id, room_number, title, rental_mode, description, rent, deposit)
         VALUES ($1, 1, 'invalid whole', 'whole', 'x', 100, 100)`,
        [graph.apartmentId],
      );

      await expectSqlError(
        db,
        '23514',
        `INSERT INTO listings
           (apartment_id, room_number, title, rental_mode, description, rent, deposit)
         VALUES ($1, NULL, 'invalid room', 'rooms', 'x', 100, 100)`,
        [graph.apartmentId],
      );
    });
  });

  it('rejects a listing that points at a room of another apartment', async () => {
    await inRollbackTransaction(async (db) => {
      const graph = await createListingGraph(db);
      const otherApartment = firstRow(
        await db.query<{ id: string }>(
          `INSERT INTO apartments
             (landlord_id, neighborhood, city, street_address, latitude, longitude,
              floor_number, total_area_m2)
           VALUES ($1, 'Other', 'Amman', 'Other Street', 31.95000000, 35.90000000,
                   2, 80.00)
           RETURNING id::text`,
          [graph.landlordId],
        ),
      );

      // The apartment exists, but it has no room 1, so the composite FK fails.
      await expectSqlError(
        db,
        '23503',
        `INSERT INTO listings
           (apartment_id, room_number, title, rental_mode, description, rent, deposit)
         VALUES ($1, 1, 'cross apartment', 'rooms', 'x', 100, 100)`,
        [otherApartment.id],
      );
    });
  });

  it('cascades rooms, photos and listings when an apartment is deleted', async () => {
    const counts = await inRollbackTransaction(async (db) => {
      const graph = await createListingGraph(db);

      await db.query(
        `INSERT INTO apartment_photos (apartment_id, photo_url)
         VALUES ($1, 's3://photos/test.jpg')`,
        [graph.apartmentId],
      );
      const amenity = firstRow(
        await db.query<{ id: string }>(
          `INSERT INTO amenities (name, category)
           VALUES ($1, 'comfort')
           RETURNING id::text`,
          [unique('amenity')],
        ),
      );
      await db.query(
        `INSERT INTO apartment_amenities (apartment_id, amenity_id, quantity)
         VALUES ($1, $2, 2)`,
        [graph.apartmentId, amenity.id],
      );

      await db.query(`DELETE FROM apartments WHERE id = $1`, [
        graph.apartmentId,
      ]);

      const result = firstRow(
        await db.query<{
          rooms: number;
          photos: number;
          listings: number;
          links: number;
          amenities: number;
        }>(
          `SELECT
             (SELECT count(*) FROM rooms WHERE apartment_id = $1)::int AS rooms,
             (SELECT count(*) FROM apartment_photos WHERE apartment_id = $1)::int AS photos,
             (SELECT count(*) FROM listings WHERE apartment_id = $1)::int AS listings,
             (SELECT count(*) FROM apartment_amenities WHERE apartment_id = $1)::int AS links,
             (SELECT count(*) FROM amenities WHERE id = $2)::int AS amenities`,
          [graph.apartmentId, amenity.id],
        ),
      );

      return result;
    });

    expect(counts).toEqual({
      rooms: 0,
      photos: 0,
      listings: 0,
      links: 0,
      // Amenities are shared reference data and are never cascaded away.
      amenities: 1,
    });
  });

  it('requires a positive amenity quantity', async () => {
    await inRollbackTransaction(async (db) => {
      const graph = await createListingGraph(db);
      const amenity = firstRow(
        await db.query<{ id: string }>(
          `INSERT INTO amenities (name) VALUES ($1) RETURNING id::text`,
          [unique('amenity')],
        ),
      );

      await expectSqlError(
        db,
        '23514',
        `INSERT INTO apartment_amenities (apartment_id, amenity_id, quantity)
         VALUES ($1, $2, 0)`,
        [graph.apartmentId, amenity.id],
      );
    });
  });
});
