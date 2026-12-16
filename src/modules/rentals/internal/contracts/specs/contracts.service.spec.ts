import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import { Prisma } from '../../../../../generated/prisma/client.js';
import type { IdentityFacade } from '../../../../identity/identity.facade.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { OperationsFacade } from '../../../../operations/operations.facade.js';
import type { PropertiesFacade } from '../../../../properties/properties.facade.js';
import type { ContractsRepository } from '../contracts.repository.js';
import { ContractsService } from '../contracts.service.js';
import type {
  ContractDetailRecord,
  ContractEventRecord,
} from '../contracts.types.js';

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

const STRANGER: AuthenticatedUser = {
  userId: '99',
  sessionId: '33333333-3333-4333-8333-333333333333',
  roleType: 'standard',
  roles: ['standard'],
};

const STAFF: AuthenticatedUser = {
  userId: '30',
  sessionId: '44444444-4444-4444-8444-444444444444',
  roleType: 'staff',
  roles: ['staff'],
};

const ADMIN: AuthenticatedUser = {
  userId: '1',
  sessionId: '55555555-5555-4555-8555-555555555555',
  roleType: 'admin',
  roles: ['admin'],
};

function contractDetailRecord(
  overrides: Partial<ContractDetailRecord> = {},
): ContractDetailRecord {
  const ts = new Date('2027-01-01T00:00:00.000Z');
  return {
    id: 100n,
    status: 'active',
    rental_application_id: 77n,
    planned_start: new Date('2027-02-01T00:00:00.000Z'),
    planned_end: new Date('2027-07-01T00:00:00.000Z'),
    deposit_amount: new Prisma.Decimal('12000.00'),
    agreed_rent: new Prisma.Decimal('12000.00'),
    confirmed_at: ts,
    created_at: ts,
    updated_at: ts,
    contract_terms: 'Standard residential lease terms',
    rental_applications: {
      id: 77n,
      user_id: 10n,
      listing_id: 50n,
      listings: {
        id: 50n,
        apartment_id: 40n,
        room_number: null,
        title: 'Sunny Apartment in Maadi',
        rental_mode: 'whole',
        payment_frequency: 'monthly',
        apartments: {
          id: 40n,
          landlord_id: 20n,
          city: 'Cairo',
          neighborhood: 'Maadi',
        },
      },
    },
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

  const propertiesFacadeMock = {
    getListingForRental: vi.fn(),
  };

  const operationsFacadeMock = {
    cancelAssignment: vi.fn(),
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

  const service = new ContractsService(
    repositoryMock as unknown as ContractsRepository,
    propertiesFacadeMock as unknown as PropertiesFacade,
    operationsFacadeMock as unknown as OperationsFacade,
    identityFacadeMock as unknown as IdentityFacade,
    loggerMock as unknown as Logger,
  );

  return {
    service,
    fakeTx,
    repositoryMock,
    propertiesFacadeMock,
    operationsFacadeMock,
    identityFacadeMock,
    loggerMock,
  };
}

describe('ContractsService', () => {
  it('checks listing availability and throws 404 when listing does not exist', async () => {
    const { service, propertiesFacadeMock, repositoryMock } = createSut();

    propertiesFacadeMock.getListingForRental.mockResolvedValueOnce(null);
    await expect(
      service.checkListingAvailability('50', {
        start: '2027-02-01T00:00:00.000Z',
        end: '2027-06-01T00:00:00.000Z',
      }),
    ).rejects.toMatchObject({
      code: 'LISTING_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    propertiesFacadeMock.getListingForRental.mockResolvedValueOnce({
      listingId: '50',
    });
    repositoryMock.isListingAvailable.mockResolvedValueOnce(true);

    await expect(
      service.checkListingAvailability('50', {
        start: '2027-02-01T00:00:00.000Z',
        end: '2027-06-01T00:00:00.000Z',
      }),
    ).resolves.toEqual({ listing_id: '50', is_available: true });
  });

  it('enforces tenant/landlord ownership, staff read access, and admin-only visibility for deleted contracts', async () => {
    const { service, repositoryMock } = createSut();
    const record = contractDetailRecord();
    repositoryMock.findContractById.mockResolvedValue(record);

    const tenantResult = await service.getContractById(TENANT, '100');
    expect(tenantResult.contract_id).toBe('100');
    expect(tenantResult.tenant).toEqual({
      user_id: '10',
      display_name: 'Omar Hassan',
      profile_picture_url: null,
      rating_value: 4.8,
    });
    expect(tenantResult.contract_terms).toBe(
      'Standard residential lease terms',
    );

    await expect(
      service.getContractById(LANDLORD, '100'),
    ).resolves.toMatchObject({
      contract_id: '100',
    });
    await expect(service.getContractById(STAFF, '100')).resolves.toMatchObject({
      contract_id: '100',
    });
    await expect(
      service.getContractById(STRANGER, '100'),
    ).rejects.toMatchObject({
      code: 'CONTRACT_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    const deletedRecord = contractDetailRecord({ status: 'deleted' });
    repositoryMock.findContractById.mockResolvedValue(deletedRecord);

    await expect(service.getContractById(STAFF, '100')).rejects.toMatchObject({
      code: 'CONTRACT_NOT_FOUND',
      category: 'NOT_FOUND',
    });
    await expect(service.getContractById(ADMIN, '100')).resolves.toMatchObject({
      contract_id: '100',
      status: 'deleted',
    });
  });

  it('lists contract events with ownership checks and event cursor serialization', async () => {
    const { service, repositoryMock } = createSut();
    const eventTime = new Date('2027-01-01T00:00:00.000Z');
    const eventRow: ContractEventRecord = {
      event_id: 9n,
      contract_id: 100n,
      event_type: 'created',
      event_time: eventTime,
      note: null,
      actor_user_id: 30n,
    };

    repositoryMock.findContractAccessById.mockResolvedValue({
      id: 100n,
      status: 'active',
      rental_applications: {
        user_id: 10n,
        listing_id: 50n,
        listings: {
          apartment_id: 40n,
          apartments: { landlord_id: 20n },
        },
      },
    });
    repositoryMock.findContractEventsKeyset.mockResolvedValue({
      items: [eventRow],
      nextCursor: { afterEventTime: eventTime, afterEventId: 9n },
    });

    await expect(
      service.listContractEvents(STRANGER, '100', { limit: 20 }),
    ).rejects.toMatchObject({
      code: 'CONTRACT_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    const res = await service.listContractEvents(TENANT, '100', { limit: 1 });
    expect(res).toEqual({
      items: [
        {
          event_id: '9',
          contract_id: '100',
          event_type: 'created',
          event_time: eventTime.toISOString(),
          note: null,
          actor_user_id: '30',
        },
      ],
      next_cursor: {
        after_event_time: eventTime.toISOString(),
        after_event_id: '9',
      },
      has_more: true,
    });
  });

  it('cancels linked extension assignments via OperationsFacade when completing or cancelling a contract', async () => {
    const {
      service,
      fakeTx,
      repositoryMock,
      operationsFacadeMock,
      loggerMock,
    } = createSut();

    const completedRecord = contractDetailRecord({ status: 'completed' });
    repositoryMock.transitionToCompleted.mockResolvedValue({
      contract: completedRecord,
      cancelledExtensionAssignmentIds: [88n, 89n],
    });

    const completed = await service.completeContract(STAFF, '100', {
      note: 'Move-out inspection clean',
    });

    expect(completed.status).toBe('completed');
    expect(operationsFacadeMock.cancelAssignment).toHaveBeenCalledTimes(2);
    expect(operationsFacadeMock.cancelAssignment).toHaveBeenNthCalledWith(
      1,
      {
        assignmentId: 88n,
        actorUserId: 30n,
        closureReason: 'Contract completed before extension approval.',
      },
      fakeTx,
    );
    expect(loggerMock.log).toHaveBeenCalledWith(
      {
        contractId: '100',
        actorUserId: '30',
        status: 'completed',
        cancelledExtensionsCount: 2,
      },
      'Contract marked as completed',
    );

    const cancelledRecord = contractDetailRecord({ status: 'cancelled' });
    repositoryMock.transitionToCancelled.mockResolvedValue({
      contract: cancelledRecord,
      cancelledExtensionAssignmentIds: [],
    });

    const cancelled = await service.cancelContract(STAFF, '100', {
      note: 'Mutual cancellation',
    });
    expect(cancelled.status).toBe('cancelled');
  });

  it('supports facade and sibling helper operations cleanly', async () => {
    const { service, fakeTx, repositoryMock } = createSut();
    const start = new Date('2027-02-01T00:00:00.000Z');
    const end = new Date('2027-06-01T00:00:00.000Z');

    await expect(
      service.isListingAvailableForFacade('50', end, start),
    ).resolves.toBe(false);

    repositoryMock.findUnavailableListingIds.mockResolvedValue([50n]);
    const unavailable = await service.findUnavailableListingIdsForFacade(
      ['50', '51'],
      start,
      end,
    );
    expect([...unavailable]).toEqual(['50']);

    repositoryMock.createContractWithEvents.mockResolvedValue(
      contractDetailRecord(),
    );
    const created = await service.createContractForApprovedApplication(
      {
        rentalApplicationId: 77n,
        plannedStart: start,
        plannedEnd: end,
        depositAmount: 12000,
        agreedRent: 12000,
        contractTerms: 'Standard lease',
        actorUserId: 30n,
      },
      fakeTx,
    );
    expect(created.contract_id).toBe('100');

    repositoryMock.getContractReviewContext.mockResolvedValue({
      id: 100n,
      status: 'completed',
      planned_start: start,
      planned_end: end,
      rental_applications: {
        user_id: 10n,
        listing_id: 50n,
        listings: {
          apartment_id: 40n,
          apartments: { landlord_id: 20n },
        },
      },
    });
    await expect(service.getContractForReviewForFacade('100')).resolves.toEqual(
      {
        contractId: '100',
        status: 'completed',
        tenantUserId: '10',
        landlordId: '20',
        listingId: '50',
        apartmentId: '40',
        plannedStart: start.toISOString(),
        plannedEnd: end.toISOString(),
      },
    );
  });
});
