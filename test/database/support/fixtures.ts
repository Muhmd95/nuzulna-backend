import type { Client } from 'pg';
import { firstRow, unique, uniqueNationalId } from './db.js';

type DbClient = Client;

export type ListingGraph = {
  landlordUserId: string;
  landlordId: string;
  apartmentId: string;
  roomNumber: number;
  listingId: string;
};

export type ContractGraph = ListingGraph & {
  applicantUserId: string;
  applicationId: string;
  contractId: string;
};

/** Landlord -> apartment -> room -> whole-apartment listing. */
export async function createListingGraph(db: DbClient): Promise<ListingGraph> {
  const suffix = unique('landlord');

  const landlordUser = firstRow(
    await db.query<{ user_id: string }>(
      `INSERT INTO users (user_name, email, national_id, role_type)
       VALUES ($1, $2, $3, 'landlord')
       RETURNING user_id::text`,
      [suffix, `${suffix}@example.test`, uniqueNationalId()],
    ),
  );

  const landlord = firstRow(
    await db.query<{ landlord_id: string }>(
      `INSERT INTO landlords (landlord_id, owner_type, business_phone)
       VALUES ($1, 'individual', '0790000000')
       RETURNING landlord_id::text`,
      [landlordUser.user_id],
    ),
  );

  const apartment = firstRow(
    await db.query<{ id: string }>(
      `INSERT INTO apartments
         (landlord_id, neighborhood, city, street_address, latitude, longitude,
          floor_number, total_area_m2)
       VALUES ($1, 'Test Neighborhood', 'Amman', 'Test Street', 31.95390000,
               35.91060000, 1, 100.00)
       RETURNING id::text`,
      [landlord.landlord_id],
    ),
  );

  await db.query(
    `INSERT INTO rooms (apartment_id, room_number, rent) VALUES ($1, 1, 300.00)`,
    [apartment.id],
  );

  const listing = firstRow(
    await db.query<{ id: string }>(
      `INSERT INTO listings
         (apartment_id, room_number, title, rental_mode, description, rent, deposit)
       VALUES ($1, NULL, $2, 'whole', 'A test listing', 500.00, 500.00)
       RETURNING id::text`,
      [apartment.id, suffix],
    ),
  );

  return {
    landlordUserId: landlordUser.user_id,
    landlordId: landlord.landlord_id,
    apartmentId: apartment.id,
    roomNumber: 1,
    listingId: listing.id,
  };
}

/** Listing graph plus applicant -> rental application -> active contract. */
export async function createContractGraph(
  db: DbClient,
): Promise<ContractGraph> {
  const graph = await createListingGraph(db);
  const suffix = unique('applicant');

  const applicant = firstRow(
    await db.query<{ user_id: string }>(
      `INSERT INTO users (user_name, email, national_id)
       VALUES ($1, $2, $3)
       RETURNING user_id::text`,
      [suffix, `${suffix}@example.test`, uniqueNationalId()],
    ),
  );

  const application = firstRow(
    await db.query<{ id: string }>(
      `INSERT INTO rental_applications
         (user_id, listing_id, requested_start, requested_end)
       VALUES ($1, $2, now() + interval '10 days', now() + interval '40 days')
       RETURNING id::text`,
      [applicant.user_id, graph.listingId],
    ),
  );

  const contract = firstRow(
    await db.query<{ id: string }>(
      `INSERT INTO contracts
         (rental_application_id, planned_start, planned_end, deposit_amount,
          agreed_rent, contract_terms)
       VALUES ($1, now() + interval '10 days', now() + interval '40 days',
               500.00, 500.00, '{}')
       RETURNING id::text`,
      [application.id],
    ),
  );

  return {
    ...graph,
    applicantUserId: applicant.user_id,
    applicationId: application.id,
    contractId: contract.id,
  };
}
