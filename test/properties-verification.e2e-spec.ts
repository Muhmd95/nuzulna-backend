import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { OperationsFacade } from '../src/modules/operations/operations.facade.js';
import { VerificationRepository } from '../src/modules/properties/internal/verification/verification.repository.js';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import { configureHttp } from '../src/platform/http/configure-http.js';

describe('Properties Verification (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;

  const findApartmentAccessInfoMock = vi.fn();
  const createVerificationRequestMock = vi.fn();
  const findVerificationRequestAccessInfoMock = vi.fn();
  const findVerificationRequestByIdMock = vi.fn();
  const findApartmentVerificationRequestsKeysetMock = vi.fn();
  const findModerationVerificationRequestsKeysetMock = vi.fn();
  const findStaffVerificationRequestsKeysetMock = vi.fn();
  const assignVerificationRequestMock = vi.fn();
  const cancelVerificationRequestMock = vi.fn();
  const rejectVerificationRequestMock = vi.fn();
  const completeVerificationWithReportMock = vi.fn();
  const findApartmentVerificationsMock = vi.fn();
  const findLatestApartmentVerificationMock = vi.fn();

  const createAssignmentMock = vi.fn();
  const cancelAssignmentMock = vi.fn();
  const completeAssignmentMock = vi.fn();
  const getAssignmentSummaryMock = vi.fn();
  const listStaffAssignmentsMock = vi.fn();
  const prismaUsersFindUniqueMock = vi.fn();

  const ts = new Date('2026-12-10T10:00:00.000Z');
  const fakeTx = {} as never;

  const sampleRequest = {
    id: 101n,
    apartment_id: 50n,
    assignment_id: null,
    status: 'pending' as const,
    requested_date: new Date('2026-12-15T10:00:00.000Z'),
    notes: 'Call concierge',
    cancelled_at: null,
    cancel_reason: null,
    created_at: ts,
    updated_at: ts,
    apartment_verifications: null,
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(VerificationRepository)
      .useValue({
        runInTransaction: vi.fn(
          async (callback: (tx: typeof fakeTx) => Promise<unknown>) =>
            callback(fakeTx),
        ),
        findApartmentAccessInfo: findApartmentAccessInfoMock,
        createVerificationRequest: createVerificationRequestMock,
        findVerificationRequestAccessInfo:
          findVerificationRequestAccessInfoMock,
        findVerificationRequestById: findVerificationRequestByIdMock,
        findApartmentVerificationRequestsKeyset:
          findApartmentVerificationRequestsKeysetMock,
        findModerationVerificationRequestsKeyset:
          findModerationVerificationRequestsKeysetMock,
        findStaffVerificationRequestsKeyset:
          findStaffVerificationRequestsKeysetMock,
        assignVerificationRequest: assignVerificationRequestMock,
        cancelVerificationRequest: cancelVerificationRequestMock,
        rejectVerificationRequest: rejectVerificationRequestMock,
        completeVerificationWithReport: completeVerificationWithReportMock,
        findApartmentVerifications: findApartmentVerificationsMock,
        findLatestApartmentVerification: findLatestApartmentVerificationMock,
      })
      .overrideProvider(OperationsFacade)
      .useValue({
        createAssignment: createAssignmentMock,
        cancelAssignment: cancelAssignmentMock,
        completeAssignment: completeAssignmentMock,
        getAssignmentSummary: getAssignmentSummaryMock,
        listStaffAssignments: listStaffAssignmentsMock,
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

  it('handles landlord verification request creation, listing, detail, and cancellation with auth/validation', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/apartments/50/verification-requests')
      .send({})
      .expect(401);

    const landlordToken = await signToken('10', 'landlord');
    const otherLandlordToken = await signToken('99', 'landlord');

    await request(app.getHttpServer())
      .post('/api/v1/apartments/abc/verification-requests')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({})
      .expect(400);

    findApartmentAccessInfoMock.mockResolvedValue({
      id: 50n,
      landlord_id: 10n,
    });

    await request(app.getHttpServer())
      .post('/api/v1/apartments/50/verification-requests')
      .set('Authorization', `Bearer ${otherLandlordToken}`)
      .send({})
      .expect(403);

    createVerificationRequestMock.mockResolvedValueOnce(sampleRequest);
    const createdRes = await request(app.getHttpServer())
      .post('/api/v1/apartments/50/verification-requests')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({
        requested_date: '2026-12-15T10:00:00.000Z',
        notes: 'Call concierge',
      })
      .expect(201);

    expect(createdRes.headers['x-request-id']).toBeDefined();
    expect(createdRes.body).toMatchObject({
      request_id: '101',
      apartment_id: '50',
      status: 'pending',
      assignment_id: null,
    });

    findApartmentVerificationRequestsKeysetMock.mockResolvedValueOnce({
      items: [sampleRequest],
      nextCursor: null,
    });
    const listRes = await request(app.getHttpServer())
      .get('/api/v1/apartments/50/verification-requests')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);
    expect(listRes.body.items).toHaveLength(1);

    findVerificationRequestAccessInfoMock.mockResolvedValueOnce({
      id: 101n,
      apartment_id: 50n,
      assignment_id: null,
      status: 'pending',
      apartments: { id: 50n, landlord_id: 10n },
    });
    findVerificationRequestByIdMock.mockResolvedValueOnce(sampleRequest);
    const getRes = await request(app.getHttpServer())
      .get('/api/v1/verification-requests/101')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);
    expect(getRes.body.request_id).toBe('101');

    findVerificationRequestAccessInfoMock.mockResolvedValueOnce({
      id: 101n,
      apartment_id: 50n,
      assignment_id: 45n,
      status: 'assigned',
      apartments: { id: 50n, landlord_id: 10n },
    });
    cancelVerificationRequestMock.mockResolvedValueOnce({
      ...sampleRequest,
      assignment_id: 45n,
      status: 'cancelled',
      cancelled_at: ts,
      cancel_reason: 'Withdrawn',
    });
    const cancelRes = await request(app.getHttpServer())
      .post('/api/v1/verification-requests/101/cancel')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({ cancel_reason: 'Withdrawn' })
      .expect(200);
    expect(cancelRes.body.status).toBe('cancelled');
    expect(cancelAssignmentMock).toHaveBeenCalledWith(
      {
        assignmentId: 45n,
        actorUserId: 10n,
        closureReason: 'Withdrawn',
      },
      fakeTx,
    );
  });

  it('handles moderation dispatch, /staff verification workflow, and verified records reads', async () => {
    const moderatorToken = await signToken('2', 'moderator');
    const staffToken = await signToken('18', 'staff');
    const otherStaffToken = await signToken('22', 'staff');
    const landlordToken = await signToken('10', 'landlord');

    prismaUsersFindUniqueMock.mockImplementation(
      async ({ where }: { where: { user_id: bigint } }) => {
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

    findModerationVerificationRequestsKeysetMock.mockResolvedValueOnce({
      items: [sampleRequest],
      nextCursor: null,
    });
    const modQueueRes = await request(app.getHttpServer())
      .get('/api/v1/moderation/verification-requests?status=pending')
      .set('Authorization', `Bearer ${moderatorToken}`)
      .expect(200);
    expect(modQueueRes.body.items).toHaveLength(1);

    await request(app.getHttpServer())
      .post('/api/v1/moderation/verification-requests/101/assign')
      .set('Authorization', `Bearer ${moderatorToken}`)
      .send({
        staff_id: '18',
        scheduled_start: '2026-12-12T12:00:00.000Z',
        scheduled_end: '2026-12-12T10:00:00.000Z',
      })
      .expect(400);

    findVerificationRequestAccessInfoMock.mockResolvedValueOnce({
      id: 101n,
      apartment_id: 50n,
      assignment_id: null,
      status: 'pending',
      apartments: { id: 50n, landlord_id: 10n },
    });
    createAssignmentMock.mockResolvedValueOnce({ assignmentId: 45n });
    assignVerificationRequestMock.mockResolvedValueOnce({
      ...sampleRequest,
      status: 'assigned',
      assignment_id: 45n,
    });
    const assignRes = await request(app.getHttpServer())
      .post('/api/v1/moderation/verification-requests/101/assign')
      .set('Authorization', `Bearer ${moderatorToken}`)
      .send({ staff_id: '18', priority: 'high' })
      .expect(200);
    expect(assignRes.body).toMatchObject({
      request_id: '101',
      status: 'assigned',
      assignment_id: '45',
    });

    listStaffAssignmentsMock.mockResolvedValueOnce([{ assignmentId: 45n }]);
    findStaffVerificationRequestsKeysetMock.mockResolvedValueOnce({
      items: [{ ...sampleRequest, status: 'assigned', assignment_id: 45n }],
      nextCursor: null,
    });
    const staffListRes = await request(app.getHttpServer())
      .get('/api/v1/staff/verification-requests?status=assigned')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);
    expect(staffListRes.body.items).toHaveLength(1);

    // Other staff cannot read or verify an unassigned request -> 403.
    findVerificationRequestAccessInfoMock.mockResolvedValueOnce({
      id: 101n,
      apartment_id: 50n,
      assignment_id: 45n,
      status: 'assigned',
      apartments: { id: 50n, landlord_id: 10n },
    });
    getAssignmentSummaryMock.mockResolvedValueOnce({
      assignmentId: 45n,
      staffId: 18n,
    });
    await request(app.getHttpServer())
      .get('/api/v1/staff/verification-requests/101')
      .set('Authorization', `Bearer ${otherStaffToken}`)
      .expect(403);

    // Assigned staff verifies the apartment -> 200 completed + passed report.
    findVerificationRequestAccessInfoMock.mockResolvedValueOnce({
      id: 101n,
      apartment_id: 50n,
      assignment_id: 45n,
      status: 'assigned',
      apartments: { id: 50n, landlord_id: 10n },
    });
    getAssignmentSummaryMock.mockResolvedValueOnce({
      assignmentId: 45n,
      staffId: 18n,
    });
    completeVerificationWithReportMock.mockResolvedValueOnce({
      ...sampleRequest,
      status: 'completed',
      assignment_id: 45n,
      apartment_verifications: {
        request_id: 101n,
        verification_date: ts,
        result: 'passed',
        findings: 'All rooms verified',
        created_at: ts,
        updated_at: ts,
      },
    });
    const verifyRes = await request(app.getHttpServer())
      .post('/api/v1/staff/verification-requests/101/verify')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ findings: 'All rooms verified' })
      .expect(200);
    expect(verifyRes.body.status).toBe('completed');
    expect(verifyRes.body.verification.result).toBe('passed');
    expect(completeAssignmentMock).toHaveBeenCalledWith(
      {
        assignmentId: 45n,
        actorUserId: 18n,
        outcomeSummary: 'All rooms verified',
      },
      fakeTx,
    );

    // Reject validates non-empty reason (400) and rejects without apartment_verifications row (200).
    await request(app.getHttpServer())
      .post('/api/v1/staff/verification-requests/102/reject')
      .set('Authorization', `Bearer ${moderatorToken}`)
      .send({ reason: '   ' })
      .expect(400);

    findVerificationRequestAccessInfoMock.mockResolvedValueOnce({
      id: 102n,
      apartment_id: 50n,
      assignment_id: null,
      status: 'pending',
      apartments: { id: 50n, landlord_id: 10n },
    });
    rejectVerificationRequestMock.mockResolvedValueOnce({
      ...sampleRequest,
      id: 102n,
      status: 'cancelled',
      cancelled_at: ts,
      cancel_reason: 'Blurry photos',
    });
    const rejectRes = await request(app.getHttpServer())
      .post('/api/v1/staff/verification-requests/102/reject')
      .set('Authorization', `Bearer ${moderatorToken}`)
      .send({ reason: 'Blurry photos' })
      .expect(200);
    expect(rejectRes.body.status).toBe('cancelled');
    expect(rejectRes.body.verification).toBeNull();

    // Apartment verified records reads (200 list, 404 latest when missing, 200 latest when present).
    findApartmentAccessInfoMock.mockResolvedValue({
      id: 50n,
      landlord_id: 10n,
    });
    findApartmentVerificationsMock.mockResolvedValueOnce([
      {
        request_id: 101n,
        verification_date: ts,
        result: 'passed',
        findings: 'All rooms verified',
        created_at: ts,
        updated_at: ts,
      },
    ]);
    const verificationsRes = await request(app.getHttpServer())
      .get('/api/v1/apartments/50/verifications')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);
    expect(verificationsRes.body.items).toHaveLength(1);

    findLatestApartmentVerificationMock.mockResolvedValueOnce(null);
    const latest404 = await request(app.getHttpServer())
      .get('/api/v1/apartments/50/verifications/latest')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(404);
    expect(latest404.body.errorCode).toBe('VERIFICATION_NOT_FOUND');
  });
});
