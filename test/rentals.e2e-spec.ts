import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { IdentityFacade } from '../src/modules/identity/identity.facade.js';
import { OperationsFacade } from '../src/modules/operations/operations.facade.js';
import { PropertiesFacade } from '../src/modules/properties/properties.facade.js';
import { RentalApplicationsRepository } from '../src/modules/rentals/internal/applications/rental-applications.repository.js';
import { ContractsRepository } from '../src/modules/rentals/internal/contracts/contracts.repository.js';
import { ExtensionsRepository } from '../src/modules/rentals/internal/extensions/extensions.repository.js';
import { ViewingsRepository } from '../src/modules/rentals/internal/viewings/viewings.repository.js';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import { configureHttp } from '../src/platform/http/configure-http.js';

describe('Rentals (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;

  const fakeTx = {} as never;

  const contractsRepoMock = {
    runInTransaction: vi.fn(
      async (cb: (tx: typeof fakeTx) => Promise<unknown>) => cb(fakeTx),
    ),
    isListingAvailable: vi.fn(),
    findUnavailableListingIds: vi.fn(),
    createContractWithEvents: vi.fn(),
    updateContractPlannedEnd: vi.fn(),
    insertContractEvent: vi.fn(),
    findContractById: vi.fn(),
    findContractAccessById: vi.fn(),
    findMyContractsKeyset: vi.fn(),
    findContractsKeyset: vi.fn(),
    findContractEventsKeyset: vi.fn(),
    transitionToCompleted: vi.fn(),
    transitionToCancelled: vi.fn(),
    softDeleteContract: vi.fn(),
    getContractReviewContext: vi.fn(),
  };

  const applicationsRepoMock = {
    runInTransaction: vi.fn(
      async (cb: (tx: typeof fakeTx) => Promise<unknown>) => cb(fakeTx),
    ),
    createApplication: vi.fn(),
    findApplicationById: vi.fn(),
    findApplicationAccessById: vi.fn(),
    findMyApplicationsKeyset: vi.fn(),
    findLandlordApplicationsKeyset: vi.fn(),
    findModerationApplicationsKeyset: vi.fn(),
    findStaffApplicationsKeyset: vi.fn(),
    updateStatus: vi.fn(),
    setAssignmentId: vi.fn(),
    getApplicationForViewingContext: vi.fn(),
  };

  const extensionsRepoMock = {
    runInTransaction: vi.fn(
      async (cb: (tx: typeof fakeTx) => Promise<unknown>) => cb(fakeTx),
    ),
    createExtensionRequest: vi.fn(),
    findExtensionById: vi.fn(),
    findExtensionAccessById: vi.fn(),
    findMyExtensionsKeyset: vi.fn(),
    findLandlordExtensionsKeyset: vi.fn(),
    findModerationExtensionsKeyset: vi.fn(),
    findStaffExtensionsKeyset: vi.fn(),
    updateStatus: vi.fn(),
    setAssignmentId: vi.fn(),
  };

  const viewingsRepoMock = {
    runInTransaction: vi.fn(
      async (cb: (tx: typeof fakeTx) => Promise<unknown>) => cb(fakeTx),
    ),
    createViewingRequest: vi.fn(),
    findViewingById: vi.fn(),
    findViewingAccessById: vi.fn(),
    findApplicationForViewing: vi.fn(),
    findOpenViewingByApplicationId: vi.fn(),
    cancelOpenViewingForApplication: vi.fn(),
    cancelAppointmentIfOpen: vi.fn(),
    findMyViewingsKeyset: vi.fn(),
    findLandlordViewingsKeyset: vi.fn(),
    findModerationViewingsKeyset: vi.fn(),
    findStaffViewingsKeyset: vi.fn(),
    updateStatus: vi.fn(),
    setAssignmentId: vi.fn(),
    scheduleAppointment: vi.fn(),
    recordOutcome: vi.fn(),
  };

  const propertiesFacadeMock = {
    getListingForRental: vi.fn(),
    getListingViewingDetails: vi.fn(),
  };

  const operationsFacadeMock = {
    createAssignment: vi.fn(),
    cancelAssignment: vi.fn(),
    completeAssignment: vi.fn(),
    listStaffAssignments: vi.fn(),
  };

  const identityFacadeMock = {
    getPublicUserSummaries: vi.fn(),
  };

  const prismaUsersFindUniqueMock = vi.fn();

  const ts = new Date('2026-12-16T10:00:00.000Z');
  const startDate = new Date('2027-01-01T00:00:00.000Z');
  const endDate = new Date('2027-06-01T00:00:00.000Z');
  const extendedEndDate = new Date('2027-09-01T00:00:00.000Z');

  const sampleListing = {
    id: 50n,
    apartment_id: 10n,
    room_number: null,
    title: 'Sunny 2BR in Maadi',
    rental_mode: 'whole' as const,
    rent: new Prisma.Decimal('12000.00'),
    deposit: new Prisma.Decimal('12000.00'),
    payment_frequency: 'monthly' as const,
    listing_status: 'published' as const,
    apartments: {
      id: 10n,
      landlord_id: 10n,
      city: 'Cairo',
      neighborhood: 'Maadi',
    },
  };

  const sampleContract = {
    id: 900n,
    status: 'active' as const,
    rental_application_id: 300n,
    planned_start: startDate,
    planned_end: endDate,
    deposit_amount: new Prisma.Decimal('12000.00'),
    agreed_rent: new Prisma.Decimal('12000.00'),
    confirmed_at: ts,
    contract_terms: 'Standard lease terms.',
    created_at: ts,
    updated_at: ts,
    rental_applications: {
      id: 300n,
      user_id: 20n,
      listing_id: 50n,
      listings: {
        id: 50n,
        apartment_id: 10n,
        room_number: null,
        title: 'Sunny 2BR in Maadi',
        rental_mode: 'whole' as const,
        payment_frequency: 'monthly' as const,
        apartments: {
          id: 10n,
          landlord_id: 10n,
          city: 'Cairo',
          neighborhood: 'Maadi',
        },
      },
    },
  };

  const sampleContractAccess = {
    id: 900n,
    status: 'active' as const,
    rental_application_id: 300n,
    planned_start: startDate,
    planned_end: endDate,
    rental_applications: {
      user_id: 20n,
      listing_id: 50n,
      listings: {
        apartment_id: 10n,
        apartments: { landlord_id: 10n },
      },
    },
  };

  const sampleApplication = {
    id: 300n,
    user_id: 20n,
    listing_id: 50n,
    assignment_id: null,
    status: 'pending' as const,
    requested_start: startDate,
    requested_end: endDate,
    note: 'Quiet tenant',
    created_at: ts,
    updated_at: ts,
    listings: sampleListing,
    contracts: null,
  };

  const sampleExtension = {
    request_id: 400n,
    contract_id: 900n,
    requested_end: extendedEndDate,
    status: 'pending' as const,
    note: 'Extending for summer',
    assignment_id: null,
    created_at: ts,
    updated_at: ts,
    contracts: {
      id: 900n,
      status: 'active' as const,
      planned_start: startDate,
      planned_end: endDate,
      rental_applications: {
        id: 300n,
        user_id: 20n,
        listing_id: 50n,
        listings: {
          id: 50n,
          apartment_id: 10n,
          room_number: null,
          title: 'Sunny 2BR in Maadi',
          rental_mode: 'whole' as const,
          apartments: {
            id: 10n,
            landlord_id: 10n,
            city: 'Cairo',
            neighborhood: 'Maadi',
          },
        },
      },
    },
  };

  const sampleViewing = {
    id: 500n,
    assignment_id: null,
    status: 'pending' as const,
    rental_application_id: 300n,
    requested_time: new Date('2026-12-20T14:00:00.000Z'),
    note: 'Afternoon preferred',
    created_at: ts,
    updated_at: ts,
    rental_applications: {
      id: 300n,
      user_id: 20n,
      listing_id: 50n,
      listings: {
        apartment_id: 10n,
        apartments: { landlord_id: 10n },
      },
    },
    viewing_appointments: null,
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    prismaUsersFindUniqueMock.mockImplementation(
      async ({ where }: { where: { user_id: bigint } }) => {
        if (where.user_id === 1n) {
          return {
            role_type: 'admin',
            account_status: 'active',
            admins: { admin_id: 1n },
          };
        }
        if (where.user_id === 2n) {
          return {
            role_type: 'moderator',
            account_status: 'active',
            moderators: { moderator_id: 2n },
          };
        }
        return {
          role_type: 'staff',
          account_status: 'active',
          staff: { staff_id: where.user_id, status: 'active' },
        };
      },
    );

    identityFacadeMock.getPublicUserSummaries.mockResolvedValue(
      new Map([
        [
          '20',
          {
            userId: '20',
            displayName: 'Ali Hassan',
            profilePictureUrl: null,
            ratingValue: null,
          },
        ],
      ]),
    );

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ContractsRepository)
      .useValue(contractsRepoMock)
      .overrideProvider(RentalApplicationsRepository)
      .useValue(applicationsRepoMock)
      .overrideProvider(ExtensionsRepository)
      .useValue(extensionsRepoMock)
      .overrideProvider(ViewingsRepository)
      .useValue(viewingsRepoMock)
      .overrideProvider(PropertiesFacade)
      .useValue(propertiesFacadeMock)
      .overrideProvider(OperationsFacade)
      .useValue(operationsFacadeMock)
      .overrideProvider(IdentityFacade)
      .useValue(identityFacadeMock)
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

  it('handles public availability check, contract reads, and staff/moderator/admin lifecycle routes', async () => {
    // @Public() availability check
    propertiesFacadeMock.getListingForRental.mockResolvedValueOnce({
      listingId: '50',
      apartmentId: '10',
      landlordId: '10',
      roomNumber: null,
      rentalMode: 'whole',
      listingStatus: 'published',
      rent: 12000,
      deposit: 12000,
      paymentFrequency: 'monthly',
      title: 'Sunny 2BR in Maadi',
      city: 'Cairo',
      neighborhood: 'Maadi',
    });
    contractsRepoMock.isListingAvailable.mockResolvedValueOnce(true);

    const availRes = await request(app.getHttpServer())
      .get(
        '/api/v1/rentals/listings/50/availability?start=2027-01-01T00:00:00.000Z&end=2027-06-01T00:00:00.000Z',
      )
      .expect(200);
    expect(availRes.headers['x-request-id']).toBeDefined();
    expect(availRes.body).toEqual({
      listing_id: '50',
      is_available: true,
    });

    // Invalid interval -> 400
    await request(app.getHttpServer())
      .get(
        '/api/v1/rentals/listings/50/availability?start=2027-06-01T00:00:00.000Z&end=2027-01-01T00:00:00.000Z',
      )
      .expect(400);

    // Protected routes require auth
    await request(app.getHttpServer())
      .get('/api/v1/rentals/contracts/me')
      .expect(401);

    const standardToken = await signToken('20', 'standard');
    const otherStandardToken = await signToken('21', 'standard');
    const landlordToken = await signToken('10', 'landlord');
    const moderatorToken = await signToken('2', 'moderator');
    const staffToken = await signToken('18', 'staff');
    const adminToken = await signToken('1', 'admin');

    // Role enforcement: staff cannot call /contracts/me; standard cannot call /contracts
    await request(app.getHttpServer())
      .get('/api/v1/rentals/contracts/me')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/rentals/contracts')
      .set('Authorization', `Bearer ${standardToken}`)
      .expect(403);

    contractsRepoMock.findMyContractsKeyset.mockResolvedValueOnce({
      items: [sampleContract],
      nextCursor: null,
    });
    const myContractsRes = await request(app.getHttpServer())
      .get('/api/v1/rentals/contracts/me')
      .set('Authorization', `Bearer ${standardToken}`)
      .expect(200);
    expect(myContractsRes.body.items).toHaveLength(1);
    expect(myContractsRes.body.items[0].contract_id).toBe('900');

    contractsRepoMock.findContractsKeyset.mockResolvedValueOnce({
      items: [sampleContract],
      nextCursor: null,
    });
    const opsContractsRes = await request(app.getHttpServer())
      .get('/api/v1/rentals/contracts?status=active')
      .set('Authorization', `Bearer ${moderatorToken}`)
      .expect(200);
    expect(opsContractsRes.body.items).toHaveLength(1);

    // Ownership scoping on GET /contracts/:id and /events
    contractsRepoMock.findContractById.mockResolvedValueOnce(sampleContract);
    await request(app.getHttpServer())
      .get('/api/v1/rentals/contracts/900')
      .set('Authorization', `Bearer ${otherStandardToken}`)
      .expect(403);

    contractsRepoMock.findContractById.mockResolvedValueOnce(sampleContract);
    const detailRes = await request(app.getHttpServer())
      .get('/api/v1/rentals/contracts/900')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);
    expect(detailRes.body.contract_id).toBe('900');

    contractsRepoMock.findContractAccessById.mockResolvedValueOnce(
      sampleContractAccess,
    );
    contractsRepoMock.findContractEventsKeyset.mockResolvedValueOnce({
      items: [
        {
          event_id: 1n,
          contract_id: 900n,
          event_type: 'created',
          event_time: ts,
          note: 'Approved',
          actor_user_id: 18n,
        },
      ],
      nextCursor: null,
    });
    const eventsRes = await request(app.getHttpServer())
      .get('/api/v1/rentals/contracts/900/events')
      .set('Authorization', `Bearer ${standardToken}`)
      .expect(200);
    expect(eventsRes.body.items).toHaveLength(1);

    // Cancel requires note (400), then succeeds for staff (200)
    await request(app.getHttpServer())
      .post('/api/v1/rentals/contracts/900/cancel')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({})
      .expect(400);

    contractsRepoMock.transitionToCancelled.mockResolvedValueOnce({
      contract: { ...sampleContract, status: 'cancelled' },
      cancelledExtensionAssignmentIds: [],
    });
    const cancelRes = await request(app.getHttpServer())
      .post('/api/v1/rentals/contracts/900/cancel')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ note: 'Mutual termination' })
      .expect(200);
    expect(cancelRes.body.status).toBe('cancelled');

    // DELETE /contracts/:id is admin-only
    await request(app.getHttpServer())
      .delete('/api/v1/rentals/contracts/900')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(403);

    contractsRepoMock.softDeleteContract.mockResolvedValueOnce(undefined);
    await request(app.getHttpServer())
      .delete('/api/v1/rentals/contracts/900')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);
  });

  it('handles rental applications workflow across standard, landlord, moderator, and staff roles', async () => {
    const standardToken = await signToken('20', 'standard');
    const landlordToken = await signToken('10', 'landlord');
    const moderatorToken = await signToken('2', 'moderator');
    const staffToken = await signToken('18', 'staff');

    // Role check + Zod check
    await request(app.getHttpServer())
      .post('/api/v1/rentals/applications')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({})
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/rentals/applications')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        listing_id: '50',
        requested_start: '2027-06-01T00:00:00.000Z',
        requested_end: '2027-01-01T00:00:00.000Z',
      })
      .expect(400);

    propertiesFacadeMock.getListingForRental.mockResolvedValueOnce({
      listingId: '50',
      apartmentId: '10',
      landlordId: '10',
      roomNumber: null,
      rentalMode: 'whole',
      listingStatus: 'published',
      rent: 12000,
      deposit: 12000,
      paymentFrequency: 'monthly',
      title: 'Sunny 2BR in Maadi',
      city: 'Cairo',
      neighborhood: 'Maadi',
    });
    contractsRepoMock.isListingAvailable.mockResolvedValueOnce(true);
    applicationsRepoMock.createApplication.mockResolvedValueOnce(
      sampleApplication,
    );

    const submitRes = await request(app.getHttpServer())
      .post('/api/v1/rentals/applications')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        listing_id: '50',
        requested_start: '2027-01-01T00:00:00.000Z',
        requested_end: '2027-06-01T00:00:00.000Z',
        note: 'Quiet tenant',
      })
      .expect(201);
    expect(submitRes.body.application_id).toBe('300');

    // Landlord list + approve
    applicationsRepoMock.findLandlordApplicationsKeyset.mockResolvedValueOnce({
      items: [sampleApplication],
      nextCursor: null,
    });
    const landlordListRes = await request(app.getHttpServer())
      .get('/api/v1/rentals/landlord/applications')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);
    expect(landlordListRes.body.items[0].applicant.display_name).toBe(
      'Ali Hassan',
    );

    applicationsRepoMock.findApplicationAccessById.mockResolvedValueOnce({
      ...sampleApplication,
      staff_assignments: null,
    });
    applicationsRepoMock.updateStatus.mockResolvedValueOnce({
      ...sampleApplication,
      status: 'landlord_approved',
    });
    const landlordApproveRes = await request(app.getHttpServer())
      .post('/api/v1/rentals/landlord/applications/300/approve')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({ note: 'Welcome' })
      .expect(200);
    expect(landlordApproveRes.body.status).toBe('landlord_approved');

    // Moderator queue + assign
    applicationsRepoMock.findModerationApplicationsKeyset.mockResolvedValueOnce(
      {
        items: [{ ...sampleApplication, status: 'landlord_approved' }],
        nextCursor: null,
      },
    );
    await request(app.getHttpServer())
      .get('/api/v1/rentals/moderation/applications')
      .set('Authorization', `Bearer ${moderatorToken}`)
      .expect(200);

    applicationsRepoMock.findApplicationAccessById.mockResolvedValueOnce({
      ...sampleApplication,
      status: 'landlord_approved',
      staff_assignments: null,
    });
    operationsFacadeMock.createAssignment.mockResolvedValueOnce({
      assignmentId: 45n,
    });
    applicationsRepoMock.setAssignmentId.mockResolvedValueOnce({
      ...sampleApplication,
      status: 'landlord_approved',
      assignment_id: 45n,
    });
    const assignRes = await request(app.getHttpServer())
      .post('/api/v1/rentals/moderation/applications/300/assign')
      .set('Authorization', `Bearer ${moderatorToken}`)
      .send({ staff_id: '18' })
      .expect(200);
    expect(assignRes.body.assignment_id).toBe('45');

    // Staff list + final approve -> creates contract
    operationsFacadeMock.listStaffAssignments.mockResolvedValueOnce([
      { assignmentId: 45n },
    ]);
    applicationsRepoMock.findStaffApplicationsKeyset.mockResolvedValueOnce({
      items: [
        {
          ...sampleApplication,
          status: 'landlord_approved',
          assignment_id: 45n,
        },
      ],
      nextCursor: null,
    });
    await request(app.getHttpServer())
      .get('/api/v1/rentals/staff/applications')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);

    applicationsRepoMock.findApplicationAccessById.mockResolvedValueOnce({
      ...sampleApplication,
      status: 'landlord_approved',
      assignment_id: 45n,
      staff_assignments: { assignment_id: 45n, staff_id: 18n },
    });
    contractsRepoMock.isListingAvailable.mockResolvedValueOnce(true);
    applicationsRepoMock.updateStatus.mockResolvedValueOnce({
      ...sampleApplication,
      status: 'approved',
      assignment_id: 45n,
    });
    contractsRepoMock.createContractWithEvents.mockResolvedValueOnce(
      sampleContract,
    );
    operationsFacadeMock.completeAssignment.mockResolvedValueOnce(undefined);

    const staffApproveRes = await request(app.getHttpServer())
      .post('/api/v1/rentals/staff/applications/300/approve')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ contract_terms: 'Standard lease terms.' })
      .expect(200);
    expect(staffApproveRes.body.application.status).toBe('approved');
    expect(staffApproveRes.body.contract.contract_id).toBe('900');
  });

  it('handles lease extensions workflow across standard, landlord, moderator, and staff roles', async () => {
    const standardToken = await signToken('20', 'standard');
    const landlordToken = await signToken('10', 'landlord');
    const moderatorToken = await signToken('2', 'moderator');
    const staffToken = await signToken('18', 'staff');

    // Submit extension (standard only)
    await request(app.getHttpServer())
      .post('/api/v1/rentals/contracts/900/extensions')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({ requested_end: extendedEndDate.toISOString() })
      .expect(403);

    contractsRepoMock.findContractAccessById.mockResolvedValueOnce(
      sampleContractAccess,
    );
    contractsRepoMock.isListingAvailable.mockResolvedValueOnce(true);
    extensionsRepoMock.createExtensionRequest.mockResolvedValueOnce(
      sampleExtension,
    );
    const submitExtRes = await request(app.getHttpServer())
      .post('/api/v1/rentals/contracts/900/extensions')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        requested_end: extendedEndDate.toISOString(),
        note: 'Extending for summer',
      })
      .expect(201);
    expect(submitExtRes.body.request_id).toBe('400');

    // Landlord approve
    extensionsRepoMock.findExtensionAccessById.mockResolvedValueOnce({
      ...sampleExtension,
      staff_assignments: null,
    });
    extensionsRepoMock.updateStatus.mockResolvedValueOnce({
      ...sampleExtension,
      status: 'landlord_approved',
    });
    const landlordExtRes = await request(app.getHttpServer())
      .post('/api/v1/rentals/landlord/extensions/400/approve')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({})
      .expect(200);
    expect(landlordExtRes.body.status).toBe('landlord_approved');

    // Moderator assign
    extensionsRepoMock.findExtensionAccessById.mockResolvedValueOnce({
      ...sampleExtension,
      status: 'landlord_approved',
      staff_assignments: null,
    });
    operationsFacadeMock.createAssignment.mockResolvedValueOnce({
      assignmentId: 46n,
    });
    extensionsRepoMock.setAssignmentId.mockResolvedValueOnce({
      ...sampleExtension,
      status: 'landlord_approved',
      assignment_id: 46n,
    });
    await request(app.getHttpServer())
      .post('/api/v1/rentals/moderation/extensions/400/assign')
      .set('Authorization', `Bearer ${moderatorToken}`)
      .send({ staff_id: '18' })
      .expect(200);

    // Staff approve
    extensionsRepoMock.findExtensionAccessById.mockResolvedValueOnce({
      ...sampleExtension,
      status: 'landlord_approved',
      assignment_id: 46n,
      staff_assignments: { assignment_id: 46n, staff_id: 18n },
    });
    contractsRepoMock.isListingAvailable.mockResolvedValueOnce(true);
    extensionsRepoMock.updateStatus.mockResolvedValueOnce({
      ...sampleExtension,
      status: 'approved',
      assignment_id: 46n,
    });
    contractsRepoMock.updateContractPlannedEnd.mockResolvedValueOnce(
      sampleContract,
    );
    contractsRepoMock.insertContractEvent.mockResolvedValueOnce(undefined);
    operationsFacadeMock.completeAssignment.mockResolvedValueOnce(undefined);

    const staffExtRes = await request(app.getHttpServer())
      .post('/api/v1/rentals/staff/extensions/400/approve')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ note: 'Approved extension' })
      .expect(200);
    expect(staffExtRes.body.status).toBe('approved');
  });

  it('handles viewings workflow across standard, landlord, moderator, and staff roles', async () => {
    const standardToken = await signToken('20', 'standard');
    const landlordToken = await signToken('10', 'landlord');
    const moderatorToken = await signToken('2', 'moderator');
    const staffToken = await signToken('18', 'staff');

    // Request viewing (standard only)
    viewingsRepoMock.findApplicationForViewing.mockResolvedValueOnce({
      id: 300n,
      user_id: 20n,
      listing_id: 50n,
      status: 'pending',
      requested_start: startDate,
      requested_end: endDate,
      listings: {
        apartment_id: 10n,
        apartments: { landlord_id: 10n },
      },
    });
    viewingsRepoMock.createViewingRequest.mockResolvedValueOnce(sampleViewing);
    propertiesFacadeMock.getListingViewingDetails.mockResolvedValueOnce({
      listingId: '50',
      apartmentId: '10',
      landlordId: '10',
      roomNumber: null,
      rentalMode: 'whole',
      listingStatus: 'published',
      city: 'Cairo',
      neighborhood: 'Maadi',
      streetAddress: '10 Road 9',
      floorNumber: 2,
    });

    const reqViewingRes = await request(app.getHttpServer())
      .post('/api/v1/rentals/applications/300/viewing')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        requested_time: '2026-12-20T14:00:00.000Z',
        note: 'Afternoon preferred',
      })
      .expect(201);
    expect(reqViewingRes.body.request_id).toBe('500');

    // Landlord approve
    viewingsRepoMock.findViewingAccessById.mockResolvedValueOnce({
      ...sampleViewing,
      staff_assignments: null,
      viewing_appointments: null,
    });
    viewingsRepoMock.updateStatus.mockResolvedValueOnce({
      ...sampleViewing,
      status: 'landlord_approved',
    });
    propertiesFacadeMock.getListingViewingDetails.mockResolvedValueOnce(null);

    const landlordViewingRes = await request(app.getHttpServer())
      .post('/api/v1/rentals/landlord/viewings/500/approve')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({})
      .expect(200);
    expect(landlordViewingRes.body.status).toBe('landlord_approved');

    // Moderator assign
    viewingsRepoMock.findViewingAccessById.mockResolvedValueOnce({
      ...sampleViewing,
      status: 'landlord_approved',
      staff_assignments: null,
      viewing_appointments: null,
    });
    operationsFacadeMock.createAssignment.mockResolvedValueOnce({
      assignmentId: 47n,
    });
    viewingsRepoMock.setAssignmentId.mockResolvedValueOnce({
      ...sampleViewing,
      status: 'landlord_approved',
      assignment_id: 47n,
    });
    propertiesFacadeMock.getListingViewingDetails.mockResolvedValueOnce(null);

    await request(app.getHttpServer())
      .post('/api/v1/rentals/moderation/viewings/500/assign')
      .set('Authorization', `Bearer ${moderatorToken}`)
      .send({ staff_id: '18' })
      .expect(200);

    // Staff schedule: invalid end <= start -> 400
    await request(app.getHttpServer())
      .post('/api/v1/rentals/staff/viewings/500/schedule')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        scheduled_start: '2026-12-20T15:00:00.000Z',
        scheduled_end: '2026-12-20T14:00:00.000Z',
      })
      .expect(400);

    viewingsRepoMock.findViewingAccessById.mockResolvedValueOnce({
      ...sampleViewing,
      status: 'landlord_approved',
      assignment_id: 47n,
      staff_assignments: { assignment_id: 47n, staff_id: 18n },
      viewing_appointments: null,
    });
    viewingsRepoMock.scheduleAppointment.mockResolvedValueOnce({
      ...sampleViewing,
      status: 'approved',
      assignment_id: 47n,
      viewing_appointments: {
        request_id: 500n,
        scheduled_start: new Date('2026-12-20T14:00:00.000Z'),
        scheduled_end: new Date('2026-12-20T15:00:00.000Z'),
        outcome: null,
        note: null,
        created_at: ts,
        updated_at: ts,
      },
    });
    propertiesFacadeMock.getListingViewingDetails.mockResolvedValueOnce(null);

    const scheduleRes = await request(app.getHttpServer())
      .post('/api/v1/rentals/staff/viewings/500/schedule')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        scheduled_start: '2026-12-20T14:00:00.000Z',
        scheduled_end: '2026-12-20T15:00:00.000Z',
      })
      .expect(200);
    expect(scheduleRes.body.status).toBe('approved');
    expect(scheduleRes.body.appointment?.outcome).toBeNull();

    // Staff record outcome -> completes assignment
    viewingsRepoMock.findViewingAccessById.mockResolvedValueOnce({
      ...sampleViewing,
      status: 'approved',
      assignment_id: 47n,
      staff_assignments: { assignment_id: 47n, staff_id: 18n },
      viewing_appointments: { request_id: 500n, outcome: null },
    });
    viewingsRepoMock.recordOutcome.mockResolvedValueOnce({
      ...sampleViewing,
      status: 'approved',
      assignment_id: 47n,
      viewing_appointments: {
        request_id: 500n,
        scheduled_start: new Date('2026-12-20T14:00:00.000Z'),
        scheduled_end: new Date('2026-12-20T15:00:00.000Z'),
        outcome: 'completed',
        note: 'Tenant liked the apartment',
        created_at: ts,
        updated_at: ts,
      },
    });
    operationsFacadeMock.completeAssignment.mockResolvedValueOnce(undefined);
    propertiesFacadeMock.getListingViewingDetails.mockResolvedValueOnce(null);

    const outcomeRes = await request(app.getHttpServer())
      .post('/api/v1/rentals/staff/viewings/500/outcome')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ outcome: 'completed', note: 'Tenant liked the apartment' })
      .expect(200);
    expect(outcomeRes.body.appointment?.outcome).toBe('completed');
  });
});
