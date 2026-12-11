import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { OperationsFacade } from '../../../../operations/operations.facade.js';
import type { VerificationRepository } from '../verification.repository.js';
import { VerificationService } from '../verification.service.js';
import type { VerificationRequestRecord } from '../verification.types.js';

const LANDLORD: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'landlord',
  roles: ['landlord'],
};

const OTHER_LANDLORD: AuthenticatedUser = {
  userId: '99',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'landlord',
  roles: ['landlord'],
};

const MODERATOR: AuthenticatedUser = {
  userId: '2',
  sessionId: '33333333-3333-4333-8333-333333333333',
  roleType: 'moderator',
  roles: ['moderator'],
};

const ADMIN: AuthenticatedUser = {
  userId: '1',
  sessionId: '44444444-4444-4444-8444-444444444444',
  roleType: 'admin',
  roles: ['admin'],
};

function requestRecord(
  overrides: Partial<VerificationRequestRecord> = {},
): VerificationRequestRecord {
  const ts = new Date('2026-12-10T10:00:00.000Z');
  return {
    id: 101n,
    apartment_id: 50n,
    assignment_id: null,
    status: 'pending',
    requested_date: new Date('2026-12-15T10:00:00.000Z'),
    notes: 'Call concierge on arrival',
    cancelled_at: null,
    cancel_reason: null,
    created_at: ts,
    updated_at: ts,
    apartment_verifications: null,
    ...overrides,
  };
}

function createSut() {
  const fakeTx = {} as never;
  const repositoryMock = {
    runInTransaction: vi.fn(
      async (callback: (tx: typeof fakeTx) => Promise<unknown>) =>
        callback(fakeTx),
    ),
    findApartmentAccessInfo: vi.fn(),
    createVerificationRequest: vi.fn(),
    findVerificationRequestAccessInfo: vi.fn(),
    findVerificationRequestById: vi.fn(),
    findApartmentVerificationRequestsKeyset: vi.fn(),
    findModerationVerificationRequestsKeyset: vi.fn(),
    findStaffVerificationRequestsKeyset: vi.fn(),
    assignVerificationRequest: vi.fn(),
    cancelVerificationRequest: vi.fn(),
    rejectVerificationRequest: vi.fn(),
    completeVerificationWithReport: vi.fn(),
    findApartmentVerifications: vi.fn(),
    findLatestApartmentVerification: vi.fn(),
  };

  const operationsFacadeMock = {
    createAssignment: vi.fn(),
    cancelAssignment: vi.fn(),
    completeAssignment: vi.fn(),
    getAssignmentSummary: vi.fn(),
    listStaffAssignments: vi.fn(),
  };

  const logger = {
    log: vi.fn(),
    warn: vi.fn(),
  } as unknown as Logger;

  const service = new VerificationService(
    repositoryMock as unknown as VerificationRepository,
    operationsFacadeMock as unknown as OperationsFacade,
    logger,
  );

  return { service, repositoryMock, operationsFacadeMock, fakeTx };
}

describe('VerificationService (landlord & request lifecycle)', () => {
  it('creates a pending verification request for an owned apartment and rejects non-owners', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findApartmentAccessInfo.mockResolvedValue({
      id: 50n,
      landlord_id: 10n,
    });
    repositoryMock.createVerificationRequest.mockResolvedValue(requestRecord());

    await expect(
      service.createVerificationRequest(OTHER_LANDLORD, '50', {}),
    ).rejects.toMatchObject({
      code: 'APARTMENT_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    const created = await service.createVerificationRequest(LANDLORD, '50', {
      requested_date: '2026-12-15T10:00:00.000Z',
      notes: 'Call concierge on arrival',
    });
    expect(repositoryMock.createVerificationRequest).toHaveBeenCalledWith({
      apartmentId: 50n,
      requestedDate: new Date('2026-12-15T10:00:00.000Z'),
      notes: 'Call concierge on arrival',
    });
    expect(created).toMatchObject({
      request_id: '101',
      apartment_id: '50',
      assignment_id: null,
      status: 'pending',
      verification: null,
    });
  });

  it('lists apartment verification requests with keyset pagination for owner or moderator', async () => {
    const { service, repositoryMock } = createSut();
    const ts = new Date('2026-12-10T10:00:00.000Z');
    repositoryMock.findApartmentAccessInfo.mockResolvedValue({
      id: 50n,
      landlord_id: 10n,
    });
    repositoryMock.findApartmentVerificationRequestsKeyset.mockResolvedValue({
      items: [
        requestRecord({
          status: 'completed',
          apartment_verifications: {
            request_id: 101n,
            verification_date: ts,
            result: 'passed',
            findings: 'Verified OK',
            created_at: ts,
            updated_at: ts,
          },
        }),
      ],
      nextCursor: { afterCreatedAt: ts, afterId: 101n },
    });

    await expect(
      service.listApartmentVerificationRequests(OTHER_LANDLORD, '50', {
        limit: 25,
      }),
    ).rejects.toMatchObject({
      code: 'APARTMENT_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    const page = await service.listApartmentVerificationRequests(
      MODERATOR,
      '50',
      { limit: 25 },
    );
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.verification).toMatchObject({
      request_id: '101',
      result: 'passed',
      findings: 'Verified OK',
    });
    expect(page.next_cursor).toEqual({
      after_created_at: ts.toISOString(),
      after_id: '101',
    });
  });

  it('gets single verification request for owner or moderator and blocks other landlords', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findVerificationRequestAccessInfo.mockResolvedValue({
      id: 101n,
      apartment_id: 50n,
      assignment_id: null,
      status: 'pending',
      apartments: { id: 50n, landlord_id: 10n },
    });
    repositoryMock.findVerificationRequestById.mockResolvedValue(
      requestRecord(),
    );

    await expect(
      service.getVerificationRequestById(OTHER_LANDLORD, '101'),
    ).rejects.toMatchObject({
      code: 'VERIFICATION_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    const result = await service.getVerificationRequestById(LANDLORD, '101');
    expect(result.request_id).toBe('101');
  });

  it('cancels pending and assigned requests inside a transaction and rejects terminal states', async () => {
    const { service, repositoryMock, operationsFacadeMock, fakeTx } =
      createSut();
    const cancelledAt = new Date('2026-12-11T10:00:00.000Z');

    repositoryMock.findVerificationRequestAccessInfo.mockResolvedValueOnce({
      id: 101n,
      apartment_id: 50n,
      assignment_id: null,
      status: 'completed',
      apartments: { id: 50n, landlord_id: 10n },
    });
    await expect(
      service.cancelVerificationRequest(LANDLORD, '101', {}),
    ).rejects.toMatchObject({
      code: 'INVALID_VERIFICATION_TRANSITION',
      category: 'UNPROCESSABLE',
    });

    repositoryMock.findVerificationRequestAccessInfo.mockResolvedValueOnce({
      id: 101n,
      apartment_id: 50n,
      assignment_id: 45n,
      status: 'assigned',
      apartments: { id: 50n, landlord_id: 10n },
    });
    repositoryMock.cancelVerificationRequest.mockResolvedValueOnce(
      requestRecord({
        assignment_id: 45n,
        status: 'cancelled',
        cancelled_at: cancelledAt,
        cancel_reason: 'Withdrawn by landlord',
      }),
    );

    const cancelled = await service.cancelVerificationRequest(LANDLORD, '101', {
      cancel_reason: 'Withdrawn by landlord',
    });

    expect(operationsFacadeMock.cancelAssignment).toHaveBeenCalledWith(
      {
        assignmentId: 45n,
        actorUserId: 10n,
        closureReason: 'Withdrawn by landlord',
      },
      fakeTx,
    );
    expect(repositoryMock.cancelVerificationRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 101n,
        cancelReason: 'Withdrawn by landlord',
      }),
      fakeTx,
    );
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.verification).toBeNull();
  });

  it('lists moderation verification requests with filters and keyset pagination', async () => {
    const { service, repositoryMock } = createSut();
    const ts = new Date('2026-12-10T10:00:00.000Z');

    await expect(
      service.listModerationVerificationRequests(LANDLORD, { limit: 25 }),
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_ROLE',
      category: 'FORBIDDEN',
    });

    repositoryMock.findModerationVerificationRequestsKeyset.mockResolvedValue({
      items: [requestRecord()],
      nextCursor: { afterCreatedAt: ts, afterId: 101n },
    });

    const page = await service.listModerationVerificationRequests(MODERATOR, {
      status: 'pending',
      apartment_id: '50',
      created_from: '2026-12-01T00:00:00.000Z',
      created_to: '2026-12-12T00:00:00.000Z',
      limit: 25,
    });

    expect(
      repositoryMock.findModerationVerificationRequestsKeyset,
    ).toHaveBeenCalledWith({
      status: 'pending',
      apartmentId: 50n,
      createdFrom: new Date('2026-12-01T00:00:00.000Z'),
      createdTo: new Date('2026-12-12T00:00:00.000Z'),
      cursor: undefined,
      limit: 25,
    });
    expect(page.items).toHaveLength(1);
    expect(page.next_cursor).toEqual({
      after_created_at: ts.toISOString(),
      after_id: '101',
    });
  });

  it('assigns pending requests via OperationsFacade in transaction and omits assignedByModId for admin callers', async () => {
    const { service, repositoryMock, operationsFacadeMock, fakeTx } =
      createSut();

    repositoryMock.findVerificationRequestAccessInfo.mockResolvedValueOnce({
      id: 101n,
      apartment_id: 50n,
      assignment_id: 45n,
      status: 'assigned',
      apartments: { id: 50n, landlord_id: 10n },
    });
    await expect(
      service.assignVerificationRequest(MODERATOR, '101', {
        staff_id: '18',
        priority: 'high',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_VERIFICATION_TRANSITION',
      category: 'UNPROCESSABLE',
    });

    repositoryMock.findVerificationRequestAccessInfo.mockResolvedValueOnce({
      id: 101n,
      apartment_id: 50n,
      assignment_id: null,
      status: 'pending',
      apartments: { id: 50n, landlord_id: 10n },
    });
    operationsFacadeMock.createAssignment.mockResolvedValueOnce({
      assignmentId: 45n,
    });
    repositoryMock.assignVerificationRequest.mockResolvedValueOnce(
      requestRecord({ status: 'assigned', assignment_id: 45n }),
    );

    const modAssigned = await service.assignVerificationRequest(
      MODERATOR,
      '101',
      {
        staff_id: '18',
        priority: 'high',
        scheduled_start: '2026-12-12T10:00:00.000Z',
        scheduled_end: '2026-12-12T11:30:00.000Z',
        notes: 'Verify room count',
      },
    );

    expect(operationsFacadeMock.createAssignment).toHaveBeenNthCalledWith(
      1,
      {
        staffId: 18n,
        concernCode: 'verification',
        actorUserId: 2n,
        assignedByModId: 2n,
        priority: 'high',
        scheduledStart: new Date('2026-12-12T10:00:00.000Z'),
        scheduledEnd: new Date('2026-12-12T11:30:00.000Z'),
        notes: 'Verify room count',
      },
      fakeTx,
    );
    expect(repositoryMock.assignVerificationRequest).toHaveBeenCalledWith(
      { requestId: 101n, assignmentId: 45n },
      fakeTx,
    );
    expect(modAssigned.status).toBe('assigned');
    expect(modAssigned.assignment_id).toBe('45');

    repositoryMock.findVerificationRequestAccessInfo.mockResolvedValueOnce({
      id: 102n,
      apartment_id: 50n,
      assignment_id: null,
      status: 'pending',
      apartments: { id: 50n, landlord_id: 10n },
    });
    operationsFacadeMock.createAssignment.mockResolvedValueOnce({
      assignmentId: 46n,
    });
    repositoryMock.assignVerificationRequest.mockResolvedValueOnce(
      requestRecord({ id: 102n, status: 'assigned', assignment_id: 46n }),
    );

    await service.assignVerificationRequest(ADMIN, '102', {
      staff_id: '18',
      priority: 'normal',
    });
    expect(operationsFacadeMock.createAssignment).toHaveBeenNthCalledWith(
      2,
      {
        staffId: 18n,
        concernCode: 'verification',
        actorUserId: 1n,
        priority: 'normal',
      },
      fakeTx,
    );
  });
});
