import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import { NOTIFICATION_EVENTS } from '../../../../../platform/notifications/notification-events.types.js';
import type { NotificationEventPublisher } from '../../../../../platform/notifications/notification-event.publisher.js';
import { Prisma } from '../../../../../generated/prisma/client.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { IdentityFacade } from '../../../../identity/identity.facade.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { PropertiesFacade } from '../../../../properties/properties.facade.js';
import type { ContractsService } from '../../contracts/contracts.service.js';
import type { ViewingsService } from '../../viewings/viewings.service.js';
import type { RentalApplicationsRepository } from '../rental-applications.repository.js';
import { RentalApplicationsService } from '../rental-applications.service.js';
import type {
  ApplicationAccessRecord,
  ApplicationRecord,
} from '../rental-applications.types.js';

const APPLICANT: AuthenticatedUser = {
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

function applicationRecord(
  overrides: Partial<ApplicationRecord> = {},
): ApplicationRecord {
  const ts = new Date('2027-01-01T00:00:00.000Z');
  return {
    id: 77n,
    user_id: 10n,
    listing_id: 50n,
    assignment_id: null,
    status: 'pending',
    requested_start: new Date('2027-02-01T00:00:00.000Z'),
    requested_end: new Date('2027-07-01T00:00:00.000Z'),
    note: 'Looking for 5 months',
    created_at: ts,
    updated_at: ts,
    listings: {
      id: 50n,
      apartment_id: 40n,
      room_number: null,
      title: 'Sunny Apartment',
      rental_mode: 'whole',
      rent: new Prisma.Decimal('12000.00'),
      deposit: new Prisma.Decimal('12000.00'),
      payment_frequency: 'monthly',
      rules: null,
      listing_status: 'published',
      apartments: {
        id: 40n,
        landlord_id: 20n,
        city: 'Cairo',
        neighborhood: 'Maadi',
      },
    },
    contracts: null,
    ...overrides,
  };
}

function accessRecord(
  overrides: Partial<ApplicationAccessRecord> = {},
): ApplicationAccessRecord {
  const base = applicationRecord();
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
    createApplication: vi.fn(),
    findApplicationById: vi.fn(),
    findApplicationAccessById: vi.fn(),
    findMyApplicationsKeyset: vi.fn(),
    findLandlordApplicationsKeyset: vi.fn(),
    findModerationApplicationsKeyset: vi.fn(),
    findStaffApplicationsKeyset: vi.fn(),
    updateStatus: vi.fn(),
    assignApplicationAtomic: vi.fn(),
    closeApplicationAtomic: vi.fn(),
    staffApproveApplicationAtomic: vi.fn(),
    getApplicationForViewingContext: vi.fn(),
  };

  const contractsServiceMock = {
    isListingAvailableForFacade: vi.fn(),
    getContractDetailRecordById: vi.fn(),
    formatContractDetailResponse: vi.fn(),
  };

  const propertiesFacadeMock = {
    getListingForRental: vi.fn(),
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

  const viewingsServiceMock = {
    cancelOpenViewingForApplication: vi.fn().mockResolvedValue(undefined),
  };

  const loggerMock = {
    log: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };

  const notificationEventsMock = {
    publish: vi.fn().mockResolvedValue(undefined),
  };

  const service = new RentalApplicationsService(
    repositoryMock as unknown as RentalApplicationsRepository,
    contractsServiceMock as unknown as ContractsService,
    propertiesFacadeMock as unknown as PropertiesFacade,
    identityFacadeMock as unknown as IdentityFacade,
    viewingsServiceMock as unknown as ViewingsService,
    loggerMock as unknown as Logger,
    notificationEventsMock as unknown as NotificationEventPublisher,
  );

  return {
    service,
    fakeTx,
    repositoryMock,
    contractsServiceMock,
    propertiesFacadeMock,
    viewingsServiceMock,
    notificationEventsMock,
  };
}

describe('RentalApplicationsService', () => {
  it('submits an application after verifying published listing, non-owner applicant, and pre-flight availability', async () => {
    const {
      service,
      repositoryMock,
      contractsServiceMock,
      propertiesFacadeMock,
      notificationEventsMock,
    } = createSut();

    propertiesFacadeMock.getListingForRental.mockResolvedValueOnce({
      listingId: '50',
      apartmentId: '40',
      landlordId: '10',
      listingStatus: 'published',
    });
    await expect(
      service.submitApplication(APPLICANT, {
        listing_id: '50',
        requested_start: '2027-02-01T00:00:00.000Z',
        requested_end: '2027-07-01T00:00:00.000Z',
      }),
    ).rejects.toMatchObject({
      code: 'SELF_APPLICATION_FORBIDDEN',
      category: 'FORBIDDEN',
    });

    propertiesFacadeMock.getListingForRental.mockResolvedValueOnce({
      listingId: '50',
      apartmentId: '40',
      landlordId: '20',
      listingStatus: 'published',
    });
    contractsServiceMock.isListingAvailableForFacade.mockResolvedValueOnce(
      false,
    );
    await expect(
      service.submitApplication(APPLICANT, {
        listing_id: '50',
        requested_start: '2027-02-01T00:00:00.000Z',
        requested_end: '2027-07-01T00:00:00.000Z',
      }),
    ).rejects.toMatchObject({
      code: 'LISTING_UNAVAILABLE',
      category: 'CONFLICT',
    });

    propertiesFacadeMock.getListingForRental.mockResolvedValueOnce({
      listingId: '50',
      apartmentId: '40',
      landlordId: '20',
      listingStatus: 'published',
    });
    contractsServiceMock.isListingAvailableForFacade.mockResolvedValueOnce(
      true,
    );
    repositoryMock.createApplication.mockResolvedValueOnce(applicationRecord());

    const result = await service.submitApplication(APPLICANT, {
      listing_id: '50',
      requested_start: '2027-02-01T00:00:00.000Z',
      requested_end: '2027-07-01T00:00:00.000Z',
      note: 'Looking for 5 months',
    });

    expect(result.application_id).toBe('77');
    expect(notificationEventsMock.publish).toHaveBeenCalledWith(
      NOTIFICATION_EVENTS.APPLICATION_SUBMITTED,
      {
        applicationId: '77',
        landlordId: '20',
        listingTitle: 'Sunny Apartment',
      },
    );
    expect(result.applicant).toEqual({
      user_id: '10',
      display_name: 'Omar Hassan',
      profile_picture_url: null,
      rating_value: 4.8,
    });
  });

  it('enforces landlord ownership and withdraws atomically', async () => {
    const { service, fakeTx, repositoryMock, viewingsServiceMock } =
      createSut();

    repositoryMock.findApplicationAccessById.mockResolvedValueOnce(
      accessRecord({ status: 'pending' }),
    );
    repositoryMock.updateStatus.mockResolvedValueOnce(
      applicationRecord({ status: 'landlord_approved' }),
    );

    const landlordApproved = await service.landlordApprove(LANDLORD, '77', {
      note: 'Welcome',
    });
    expect(landlordApproved.status).toBe('landlord_approved');

    repositoryMock.findApplicationAccessById.mockResolvedValueOnce(
      accessRecord({ status: 'pending' }),
    );
    repositoryMock.updateStatus.mockResolvedValueOnce(
      applicationRecord({ status: 'refused' }),
    );

    const landlordRefused = await service.landlordRefuse(LANDLORD, '77', {
      note: 'Not a fit',
    });
    expect(landlordRefused.status).toBe('refused');
    expect(
      viewingsServiceMock.cancelOpenViewingForApplication,
    ).toHaveBeenCalledWith(
      {
        applicationId: 77n,
        actorUserId: 20n,
        closureReason: 'Not a fit',
      },
      fakeTx,
    );

    repositoryMock.closeApplicationAtomic.mockResolvedValueOnce({
      user_id: 10n,
      assignment_id: 90n,
    });
    repositoryMock.findApplicationById.mockResolvedValueOnce(
      applicationRecord({ status: 'withdrawn', assignment_id: 90n }),
    );

    const withdrawn = await service.withdrawApplication(APPLICANT, '77', {
      note: 'Found another place',
    });
    expect(withdrawn.status).toBe('withdrawn');
    expect(repositoryMock.closeApplicationAtomic).toHaveBeenCalledWith({
      applicationId: 77n,
      actorUserId: 10n,
      isModOrAdmin: false,
      action: 'withdraw',
      note: 'Found another place',
    });
  });

  it('delegates moderator assignment to rentals_assign_application', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.assignApplicationAtomic.mockRejectedValueOnce(
      DomainError.conflict(
        'APPLICATION_NOT_LANDLORD_APPROVED',
        'Only landlord-approved applications can be assigned to staff.',
      ),
    );
    await expect(
      service.assignApplication(MODERATOR, '77', {
        staff_id: '30',
        priority: 'normal',
      }),
    ).rejects.toMatchObject({
      code: 'APPLICATION_NOT_LANDLORD_APPROVED',
      category: 'CONFLICT',
    });

    repositoryMock.assignApplicationAtomic.mockResolvedValueOnce({
      user_id: 10n,
      assignment_id: 90n,
    });
    repositoryMock.findApplicationById.mockResolvedValueOnce(
      applicationRecord({ status: 'landlord_approved', assignment_id: 90n }),
    );

    const assigned = await service.assignApplication(MODERATOR, '77', {
      staff_id: '30',
      priority: 'high',
      notes: 'Verify lease details',
    });

    expect(assigned.assignment_id).toBe('90');
    expect(repositoryMock.assignApplicationAtomic).toHaveBeenLastCalledWith({
      applicationId: 77n,
      staffId: 30n,
      assignedByModId: 2n,
      actorUserId: 2n,
      priority: 'high',
      notes: 'Verify lease details',
    });
  });

  it('atomically approves application and formats active contract response', async () => {
    const { service, repositoryMock, contractsServiceMock } = createSut();

    repositoryMock.staffApproveApplicationAtomic.mockRejectedValueOnce(
      DomainError.forbidden(
        'APPLICATION_ACCESS_DENIED',
        'You must be the assigned staff member, a moderator, or an admin.',
      ),
    );
    await expect(
      service.staffApprove(OTHER_STAFF, '77', {}),
    ).rejects.toMatchObject({
      code: 'APPLICATION_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    repositoryMock.staffApproveApplicationAtomic.mockResolvedValueOnce({
      user_id: 10n,
      contract_id: 100n,
    });
    const contractDetail = {
      id: 100n,
      status: 'active' as const,
      rental_application_id: 77n,
      planned_start: new Date('2027-02-01T00:00:00.000Z'),
      planned_end: new Date('2027-07-01T00:00:00.000Z'),
      deposit_amount: new Prisma.Decimal('12000.00'),
      agreed_rent: new Prisma.Decimal('12000.00'),
      confirmed_at: new Date('2027-01-01T00:00:00.000Z'),
      created_at: new Date('2027-01-01T00:00:00.000Z'),
      updated_at: new Date('2027-01-01T00:00:00.000Z'),
      contract_terms: 'No pets allowed',
      rental_applications: {
        id: 77n,
        user_id: 10n,
        listing_id: 50n,
        listings: {
          id: 50n,
          apartment_id: 40n,
          room_number: null,
          title: 'Sunny Apartment',
          rental_mode: 'whole' as const,
          payment_frequency: 'monthly' as const,
          apartments: {
            id: 40n,
            landlord_id: 20n,
            city: 'Cairo',
            neighborhood: 'Maadi',
          },
        },
      },
    };
    repositoryMock.findApplicationById.mockResolvedValueOnce(
      applicationRecord({
        status: 'approved',
        assignment_id: 90n,
        contracts: { id: 100n, status: 'active' },
      }),
    );
    contractsServiceMock.getContractDetailRecordById.mockResolvedValueOnce(
      contractDetail,
    );
    contractsServiceMock.formatContractDetailResponse.mockReturnValueOnce({
      contract_id: '100',
      status: 'active',
      rental_application_id: '77',
      planned_start: '2027-02-01T00:00:00.000Z',
      planned_end: '2027-07-01T00:00:00.000Z',
      deposit_amount: 12000,
      agreed_rent: 12000,
      confirmed_at: '2027-01-01T00:00:00.000Z',
      created_at: '2027-01-01T00:00:00.000Z',
      updated_at: '2027-01-01T00:00:00.000Z',
      tenant: {
        user_id: '10',
        display_name: 'Omar Hassan',
        profile_picture_url: null,
        rating_value: 4.8,
      },
      listing: {
        listing_id: '50',
        apartment_id: '40',
        landlord_id: '20',
        room_number: null,
        title: 'Sunny Apartment',
        rental_mode: 'whole',
        payment_frequency: 'monthly',
        city: 'Cairo',
        neighborhood: 'Maadi',
      },
      contract_terms: 'No pets allowed',
    });

    const approved = await service.staffApprove(STAFF, '77', {
      note: 'All checks passed',
    });

    expect(approved.application.status).toBe('approved');
    expect(approved.application.contract).toEqual({
      contract_id: '100',
      status: 'active',
    });
    expect(repositoryMock.staffApproveApplicationAtomic).toHaveBeenCalledWith({
      applicationId: 77n,
      actorUserId: 30n,
      isModOrAdmin: false,
      plannedStart: undefined,
      plannedEnd: undefined,
      agreedRent: undefined,
      depositAmount: undefined,
      contractTerms: undefined,
      note: 'All checks passed',
    });

    // Propagates 409 LISTING_UNAVAILABLE when trigger rejects overlapping contract
    repositoryMock.staffApproveApplicationAtomic.mockRejectedValueOnce(
      DomainError.conflict('LISTING_UNAVAILABLE', 'Unavailable'),
    );

    await expect(service.staffApprove(STAFF, '77', {})).rejects.toMatchObject({
      code: 'LISTING_UNAVAILABLE',
      category: 'CONFLICT',
    });
  });

  it('refuses landlord_approved application atomically on staff refusal', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.closeApplicationAtomic.mockResolvedValueOnce({
      user_id: 10n,
      assignment_id: 90n,
    });
    repositoryMock.findApplicationById.mockResolvedValueOnce(
      applicationRecord({ status: 'refused', assignment_id: 90n }),
    );

    const refused = await service.staffRefuse(STAFF, '77', {
      note: 'Incomplete documents',
    });
    expect(refused.status).toBe('refused');
    expect(repositoryMock.closeApplicationAtomic).toHaveBeenCalledWith({
      applicationId: 77n,
      actorUserId: 30n,
      isModOrAdmin: false,
      action: 'staff_refuse',
      note: 'Incomplete documents',
    });
  });
});
