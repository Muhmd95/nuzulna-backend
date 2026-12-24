import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { ListingsRepository } from '../src/modules/properties/internal/listings/listings.repository.js';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import { configureHttp } from '../src/platform/http/configure-http.js';
import { DomainError } from '../src/shared/errors/index.js';

describe('Properties Listings (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;

  const findApartmentAccessInfoMock = vi.fn();
  const findCreateListingPrecheckMock = vi.fn();
  const hasPassedVerificationMock = vi.fn();
  const createListingMock = vi.fn();
  const findListingAccessInfoMock = vi.fn();
  const findMyListingsKeysetMock = vi.fn();
  const findPublishedApartmentListingsKeysetMock = vi.fn();
  const findModerationListingsKeysetMock = vi.fn();
  const findPublicListingsKeysetMock = vi.fn();
  const findPublishedListingDetailByIdMock = vi.fn();
  const updateListingMock = vi.fn();
  const updateListingStatusMock = vi.fn();
  const deleteListingMock = vi.fn();
  const prismaUsersFindUniqueMock = vi.fn();

  const ts = new Date('2026-12-01T10:00:00.000Z');
  const sampleListing = {
    id: 77n,
    apartment_id: 50n,
    room_number: null,
    title: 'Sunny 2BR in Maadi',
    rental_mode: 'whole' as const,
    description: 'Bright 2BR near metro.',
    rent: new Prisma.Decimal('12000.00'),
    deposit: new Prisma.Decimal('12000.00'),
    payment_frequency: 'monthly' as const,
    rules: 'No smoking',
    listing_status: 'published' as const,
    published_at: ts,
    paused_at: null,
    created_at: ts,
    updated_at: ts,
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ListingsRepository)
      .useValue({
        findApartmentAccessInfo: findApartmentAccessInfoMock,
        findCreateListingPrecheck: findCreateListingPrecheckMock,
        hasPassedVerification: hasPassedVerificationMock,
        createListing: createListingMock,
        findListingAccessInfo: findListingAccessInfoMock,
        findMyListingsKeyset: findMyListingsKeysetMock,
        findPublishedApartmentListingsKeyset:
          findPublishedApartmentListingsKeysetMock,
        findModerationListingsKeyset: findModerationListingsKeysetMock,
        findPublicListingsKeyset: findPublicListingsKeysetMock,
        findPublishedListingDetailById: findPublishedListingDetailByIdMock,
        updateListing: updateListingMock,
        updateListingStatus: updateListingStatusMock,
        deleteListing: deleteListingMock,
      })
      .overrideProvider(PrismaService)
      .useValue({
        users: {
          findUnique: prismaUsersFindUniqueMock,
        },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  async function signToken(userId: string, role: string): Promise<string> {
    return jwtService.signAsync({
      sub: userId,
      user_id: userId,
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: [role],
    });
  }

  it('allows public reads and hides non-published listing detail with 404', async () => {
    findPublicListingsKeysetMock.mockResolvedValueOnce({
      items: [
        {
          ...sampleListing,
          apartments: {
            id: 50n,
            neighborhood: 'Maadi',
            city: 'Cairo',
            floor_number: 3,
            total_area_m2: new Prisma.Decimal('120.00'),
            bedroom_count: 2,
            bathroom_count: 1,
            furnished: true,
            rating: null,
            apartment_photos: [],
          },
          rooms: null,
        },
      ],
      nextCursor: null,
    });

    await request(app.getHttpServer()).get('/api/v1/listings').expect(404);

    const catalogRes = await request(app.getHttpServer())
      .get(
        '/api/v1/discovery/search?city=Cairo&min_rent=5000&max_rent=15000&amenity_ids=1,2&min_bedrooms=2&q=Maadi',
      )
      .expect(200);

    expect(catalogRes.headers['x-request-id']).toBeDefined();
    expect(catalogRes.body.items).toHaveLength(1);
    expect(catalogRes.body.items[0].listing_id).toBe('77');
    expect(findPublicListingsKeysetMock).toHaveBeenCalledWith(
      expect.objectContaining({
        city: 'Cairo',
        minRent: 5000,
        maxRent: 15000,
        amenityIds: [1n, 2n],
        minBedrooms: 2,
        query: 'Maadi',
        limit: 20,
      }),
    );

    await request(app.getHttpServer())
      .get('/api/v1/discovery/search?min_rent=9000&max_rent=3000')
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/v1/discovery/search?min_rating=4.5&max_rating=2')
      .expect(400);

    await request(app.getHttpServer())
      .get(
        '/api/v1/discovery/search?after_rating=4.5&after_published_at=2026-12-01T10:00:00.000Z&after_id=77',
      )
      .expect(400);

    findPublicListingsKeysetMock.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
    });
    await request(app.getHttpServer())
      .get(
        '/api/v1/discovery/search?min_rating=3.5&max_rating=5&sort_by=rating&sort_dir=desc',
      )
      .expect(200);
    expect(findPublicListingsKeysetMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        minRating: 3.5,
        maxRating: 5,
        sortBy: 'rating',
        sortDir: 'desc',
        limit: 20,
      }),
    );

    findApartmentAccessInfoMock.mockResolvedValueOnce({
      id: 50n,
      landlord_id: 10n,
    });
    findPublishedApartmentListingsKeysetMock.mockResolvedValueOnce({
      items: [sampleListing],
      nextCursor: null,
    });
    const aptRes = await request(app.getHttpServer())
      .get('/api/v1/apartments/50/listings')
      .expect(200);
    expect(aptRes.body.items).toHaveLength(1);

    findPublishedListingDetailByIdMock.mockResolvedValueOnce(null);
    const detailNotFound = await request(app.getHttpServer())
      .get('/api/v1/listings/77')
      .expect(404);
    expect(detailNotFound.body).toMatchObject({
      statusCode: 404,
      errorCode: 'LISTING_NOT_FOUND',
    });
  });

  it('enforces auth, Zod validation, and verification gate on POST /api/v1/listings and GET /api/v1/me/listings', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/listings')
      .send({})
      .expect(401);

    const standardToken = await signToken('20', 'standard');
    await request(app.getHttpServer())
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        apartment_id: '50',
        rental_mode: 'whole',
        title: 'Test',
        description: 'Desc',
        rent: 5000,
        deposit: 5000,
      })
      .expect(403);

    const landlordToken = await signToken('10', 'landlord');
    const badRoomRes = await request(app.getHttpServer())
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({
        apartment_id: '50',
        rental_mode: 'whole',
        room_number: 1,
        title: 'Invalid whole with room',
        description: 'Desc',
        rent: 5000,
        deposit: 5000,
      })
      .expect(400);
    expect(badRoomRes.body).toMatchObject({
      statusCode: 400,
      errorCode: 'VALIDATION_ERROR',
    });

    findCreateListingPrecheckMock.mockResolvedValueOnce({
      id: 50n,
      landlord_id: 10n,
      has_passed_verification: false,
      room_exists: true,
    });
    const unverifiedRes = await request(app.getHttpServer())
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({
        apartment_id: '50',
        rental_mode: 'whole',
        title: 'Unverified Apt',
        description: 'Desc',
        rent: 12000,
        deposit: 12000,
      })
      .expect(422);
    expect(unverifiedRes.body).toMatchObject({
      statusCode: 422,
      errorCode: 'LISTING_APARTMENT_NOT_VERIFIED',
    });

    findCreateListingPrecheckMock.mockResolvedValueOnce({
      id: 50n,
      landlord_id: 10n,
      has_passed_verification: true,
      room_exists: true,
    });
    createListingMock.mockResolvedValueOnce(sampleListing);
    const createdRes = await request(app.getHttpServer())
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({
        apartment_id: '50',
        rental_mode: 'whole',
        title: 'Sunny 2BR in Maadi',
        description: 'Bright 2BR near metro.',
        rent: 12000,
        deposit: 12000,
      })
      .expect(201);
    expect(createdRes.body.listing_id).toBe('77');

    findMyListingsKeysetMock.mockResolvedValueOnce({
      items: [sampleListing],
      nextCursor: null,
    });
    const meRes = await request(app.getHttpServer())
      .get('/api/v1/me/listings')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);
    expect(meRes.body.items).toHaveLength(1);
  });

  it('enforces immutable fields, moderator RBAC via RolesGuard, and 409 contract conflict on DELETE', async () => {
    const landlordToken = await signToken('10', 'landlord');
    const moderatorToken = await signToken('2', 'moderator');

    await request(app.getHttpServer())
      .patch('/api/v1/listings/77')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({ apartment_id: '51', rent: 9000 })
      .expect(400);

    prismaUsersFindUniqueMock.mockResolvedValue({
      role_type: 'moderator',
      account_status: 'active',
      moderators: { moderator_id: 2n },
    });

    findListingAccessInfoMock.mockResolvedValueOnce({
      id: 77n,
      apartment_id: 50n,
      room_number: null,
      rental_mode: 'whole',
      listing_status: 'published',
      published_at: ts,
      apartments: { id: 50n, landlord_id: 10n },
    });
    updateListingStatusMock.mockResolvedValueOnce({
      ...sampleListing,
      listing_status: 'paused',
      paused_at: ts,
    });
    const pausedRes = await request(app.getHttpServer())
      .patch('/api/v1/listings/77/status')
      .set('Authorization', `Bearer ${moderatorToken}`)
      .send({ listing_status: 'paused' })
      .expect(200);
    expect(pausedRes.body.listing_status).toBe('paused');

    findModerationListingsKeysetMock.mockResolvedValueOnce({
      items: [sampleListing],
      nextCursor: null,
    });
    const modRes = await request(app.getHttpServer())
      .get('/api/v1/moderation/listings')
      .set('Authorization', `Bearer ${moderatorToken}`)
      .expect(200);
    expect(modRes.body.items).toHaveLength(1);

    await request(app.getHttpServer())
      .get('/api/v1/moderation/listings')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(403);

    findListingAccessInfoMock.mockResolvedValueOnce({
      id: 77n,
      apartment_id: 50n,
      room_number: null,
      rental_mode: 'whole',
      listing_status: 'published',
      published_at: ts,
      apartments: { id: 50n, landlord_id: 10n },
    });
    deleteListingMock.mockRejectedValueOnce(
      DomainError.conflict(
        'LISTING_HAS_CONTRACTS',
        'Cannot delete listing while contracts reference it; archive the listing instead.',
      ),
    );
    const conflictRes = await request(app.getHttpServer())
      .delete('/api/v1/listings/77')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(409);
    expect(conflictRes.body).toMatchObject({
      statusCode: 409,
      errorCode: 'LISTING_HAS_CONTRACTS',
    });
  });
});
