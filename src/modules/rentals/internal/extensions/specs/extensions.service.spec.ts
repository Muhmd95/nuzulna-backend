import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import { NOTIFICATION_EVENTS } from '../../../../../platform/notifications/notification-events.types.js';
import type { NotificationEventPublisher } from '../../../../../platform/notifications/notification-event.publisher.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { IdentityFacade } from '../../../../identity/identity.facade.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { ContractsService } from '../../contracts/contracts.service.js';
import type { ExtensionsRepository } from '../extensions.repository.js';
import { ExtensionsService } from '../extensions.service.js';
import type {
  ExtensionAccessRecord,
  ExtensionRequestRecord,
} from '../extensions.types.js';

const TENANT: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'standard',
  roles: ['standard'],
};

const LANDLORD: AuthenticatedUser = {
  userId: '20',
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

const STAFF: AuthenticatedUser = {
  userId: '30',
  sessionId: '44444444-4444-4444-8444-444444444444',
  roleType: 'staff',
  roles: ['staff'],
};

const OTHER_STAFF: AuthenticatedUser = {
  userId: '31',
  sessionId: '55555555-5555-4555-8555-555555555555',
  roleType: 'staff',
  roles: ['staff'],
};

function extensionRecord(
  overrides: Partial<ExtensionRequestRecord> = {},
): ExtensionRequestRecord {
  const ts = new Date('2027-01-01T00:00:00.000Z');
  return {
    request_id: 501n,
    contract_id: 100n,
    requested_end: new Date('2027-09-01T00:00:00.000Z'),
    status: 'pending',
    note: 'Summer semester extension',
    assignment_id: null,
    created_at: ts,
    updated_at: ts,
    contracts: {
      id: 100n,
      status: 'active',
      planned_start: new Date('2027-02-01T00:00:00.000Z'),
      planned_end: new Date('2027-07-01T00:00:00.000Z'),
      rental_applications: {
        id: 77n,
        user_id: 10n,
        listing_id: 50n,
        listings: {
          id: 50n,
          apartment_id: 40n,
          room_number: null,
          title: 'Sunny Apartment',
          rental_mode: 'whole',
          apartments: {
            id: 40n,
            landlord_id: 20n,
            city: 'Cairo',
            neighborhood: 'Maadi',
          },
        },
      },
    },
    ...overrides,
  };
}

function extensionAccessRecord(
  overrides: Partial<ExtensionAccessRecord> = {},
): ExtensionAccessRecord {
  const base = extensionRecord();
  return {
    ...base,
    staff_assignments: null,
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
    createExtensionRequest: vi.fn(),
    findExtensionById: vi.fn(),
    findExtensionAccessById: vi.fn(),
    findMyExtensionsKeyset: vi.fn(),
    findLandlordExtensionsKeyset: vi.fn(),
    findModerationExtensionsKeyset: vi.fn(),
    findStaffExtensionsKeyset: vi.fn(),
    updateStatus: vi.fn(),
    assignExtensionAtomic: vi.fn(),
    closeExtensionAtomic: vi.fn(),
    approveExtensionAtomic: vi.fn(),
  };

  const contractsServiceMock = {
    getContractAccessForExtension: vi.fn(),
    isListingAvailableForFacade: vi.fn(),
    insertContractEventForExtension: vi.fn(),
  };

  const identityFacadeMock = {
    getPublicUserSummaries: vi.fn().mockResolvedValue(
      new Map([
        [
          '10',
          {
            userId: '10',
            displayName: 'Omar Hassan',
            profilePictureUrl: null,
            ratingValue: 4.8,
          },
        ],
      ]),
    ),
  };

  const loggerMock = {
    log: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };

  const notificationEventsMock = {
    publish: vi.fn().mockResolvedValue(undefined),
  };

  const service = new ExtensionsService(
    repositoryMock as unknown as ExtensionsRepository,
    contractsServiceMock as unknown as ContractsService,
    identityFacadeMock as unknown as IdentityFacade,
    loggerMock as unknown as Logger,
    notificationEventsMock as unknown as NotificationEventPublisher,
  );

  return {
    service,
    fakeTx,
    repositoryMock,
    contractsServiceMock,
    notificationEventsMock,
  };
}

describe('ExtensionsService', () => {
  it('submits extension after validating tenant ownership, active contract, requested_end > planned_end, and availability with excludeContractId', async () => {
    const { service, repositoryMock, contractsServiceMock } = createSut();

    contractsServiceMock.getContractAccessForExtension.mockResolvedValueOnce({
      id: 100n,
      status: 'active',
      planned_start: new Date('2027-02-01T00:00:00.000Z'),
      planned_end: new Date('2027-07-01T00:00:00.000Z'),
      rental_applications: { user_id: 99n, listing_id: 50n },
    });
    await expect(
      service.submitExtension(TENANT, '100', {
        requested_end: '2027-09-01T00:00:00.000Z',
      }),
    ).rejects.toMatchObject({
      code: 'CONTRACT_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    contractsServiceMock.getContractAccessForExtension.mockResolvedValueOnce({
      id: 100n,
      status: 'active',
      planned_start: new Date('2027-02-01T00:00:00.000Z'),
      planned_end: new Date('2027-07-01T00:00:00.000Z'),
      rental_applications: { user_id: 10n, listing_id: 50n },
    });
    await expect(
      service.submitExtension(TENANT, '100', {
        requested_end: '2027-06-01T00:00:00.000Z',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_EXTENSION_END',
      category: 'VALIDATION',
    });

    contractsServiceMock.getContractAccessForExtension.mockResolvedValueOnce({
      id: 100n,
      status: 'active',
      planned_start: new Date('2027-02-01T00:00:00.000Z'),
      planned_end: new Date('2027-07-01T00:00:00.000Z'),
      rental_applications: { user_id: 10n, listing_id: 50n },
    });
    contractsServiceMock.isListingAvailableForFacade.mockResolvedValueOnce(
      true,
    );
    repositoryMock.createExtensionRequest.mockResolvedValueOnce(
      extensionRecord(),
    );

    const created = await service.submitExtension(TENANT, '100', {
      requested_end: '2027-09-01T00:00:00.000Z',
      note: 'Summer semester extension',
    });

    expect(created.request_id).toBe('501');
    expect(
      contractsServiceMock.isListingAvailableForFacade,
    ).toHaveBeenCalledWith(
      '50',
      new Date('2027-07-01T00:00:00.000Z'),
      new Date('2027-09-01T00:00:00.000Z'),
      100n,
    );
  });

  it('handles landlord refusal with extension_refused event and atomic tenant withdrawal', async () => {
    const { service, fakeTx, repositoryMock, contractsServiceMock } =
      createSut();

    repositoryMock.findExtensionAccessById.mockResolvedValueOnce(
      extensionAccessRecord({ status: 'pending' }),
    );
    repositoryMock.updateStatus.mockResolvedValueOnce(
      extensionRecord({ status: 'refused' }),
    );

    const refused = await service.landlordRefuse(LANDLORD, '501', {
      note: 'Planned renovation',
    });
    expect(refused.status).toBe('refused');
    expect(
      contractsServiceMock.insertContractEventForExtension,
    ).toHaveBeenCalledWith(
      {
        contractId: 100n,
        eventType: 'extension_refused',
        actorUserId: 20n,
        note: 'Planned renovation',
      },
      fakeTx,
    );

    repositoryMock.closeExtensionAtomic.mockResolvedValueOnce({
      tenant_user_id: 10n,
      contract_id: 100n,
      assignment_id: 95n,
    });
    repositoryMock.findExtensionById.mockResolvedValueOnce(
      extensionRecord({ status: 'withdrawn', assignment_id: 95n }),
    );

    const withdrawn = await service.withdrawExtension(TENANT, '501', {
      note: 'No longer needed',
    });
    expect(withdrawn.status).toBe('withdrawn');
    expect(repositoryMock.closeExtensionAtomic).toHaveBeenCalledWith({
      requestId: 501n,
      actorUserId: 10n,
      isModOrAdmin: false,
      action: 'withdraw',
      note: 'No longer needed',
    });
  });

  it('delegates moderator assignment to rentals_assign_extension', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.assignExtensionAtomic.mockResolvedValueOnce({
      tenant_user_id: 10n,
      assignment_id: 95n,
    });
    repositoryMock.findExtensionById.mockResolvedValueOnce(
      extensionRecord({ status: 'landlord_approved', assignment_id: 95n }),
    );

    const assigned = await service.assignExtension(MODERATOR, '501', {
      staff_id: '30',
      priority: 'normal',
    });

    expect(assigned.assignment_id).toBe('95');
    expect(repositoryMock.assignExtensionAtomic).toHaveBeenCalledWith({
      requestId: 501n,
      staffId: 30n,
      assignedByModId: 2n,
      actorUserId: 2n,
      priority: 'normal',
    });
  });

  it('atomically approves extension and propagates 409 LISTING_UNAVAILABLE', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.approveExtensionAtomic.mockRejectedValueOnce(
      DomainError.forbidden(
        'EXTENSION_ACCESS_DENIED',
        'You must be the assigned staff member, a moderator, or an admin.',
      ),
    );
    await expect(
      service.staffApprove(OTHER_STAFF, '501', {}),
    ).rejects.toMatchObject({
      code: 'EXTENSION_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    repositoryMock.approveExtensionAtomic.mockResolvedValueOnce({
      tenant_user_id: 10n,
      contract_id: 100n,
    });
    const baseApproved = extensionRecord({
      status: 'approved',
      assignment_id: 95n,
    });
    repositoryMock.findExtensionById.mockResolvedValueOnce({
      ...baseApproved,
      contracts: {
        ...baseApproved.contracts,
        planned_end: new Date('2027-09-01T00:00:00.000Z'),
      },
    });

    const approved = await service.staffApprove(STAFF, '501', {
      note: 'Verified no overlap',
    });
    expect(approved.status).toBe('approved');
    expect(approved.contract.planned_end).toBe('2027-09-01T00:00:00.000Z');
    expect(repositoryMock.approveExtensionAtomic).toHaveBeenCalledWith({
      requestId: 501n,
      actorUserId: 30n,
      isModOrAdmin: false,
      note: 'Verified no overlap',
    });

    repositoryMock.approveExtensionAtomic.mockRejectedValueOnce(
      DomainError.conflict('LISTING_UNAVAILABLE', 'Overlap'),
    );

    await expect(service.staffApprove(STAFF, '501', {})).rejects.toMatchObject({
      code: 'LISTING_UNAVAILABLE',
      category: 'CONFLICT',
    });
  });

  it('refuses landlord_approved extension atomically on staff refusal', async () => {
    const { service, repositoryMock, notificationEventsMock } = createSut();

    repositoryMock.closeExtensionAtomic.mockResolvedValueOnce({
      tenant_user_id: 10n,
      contract_id: 100n,
      assignment_id: 95n,
    });
    repositoryMock.findExtensionById.mockResolvedValueOnce(
      extensionRecord({ status: 'refused', assignment_id: 95n }),
    );

    const refused = await service.staffRefuse(STAFF, '501', {
      note: 'Overlap found',
    });
    expect(refused.status).toBe('refused');
    expect(notificationEventsMock.publish).toHaveBeenCalledWith(
      NOTIFICATION_EVENTS.EXTENSION_REFUSED,
      {
        extensionRequestId: '501',
        recipientUserIds: ['10', '20'],
        refusedBy: 'staff',
        note: 'Overlap found',
      },
    );
    expect(repositoryMock.closeExtensionAtomic).toHaveBeenCalledWith({
      requestId: 501n,
      actorUserId: 30n,
      isModOrAdmin: false,
      action: 'staff_refuse',
      note: 'Overlap found',
    });
  });
});
