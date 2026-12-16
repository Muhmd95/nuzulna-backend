import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import { Prisma } from '../../../../../generated/prisma/client.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { IdentityFacade } from '../../../../identity/identity.facade.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { OperationsFacade } from '../../../../operations/operations.facade.js';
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
    setAssignmentId: vi.fn(),
    getApplicationForViewingContext: vi.fn(),
  };

  const contractsServiceMock = {
    isListingAvailableForFacade: vi.fn(),
    createContractForApprovedApplication: vi.fn(),
    formatContractDetailResponse: vi.fn(),
  };

  const propertiesFacadeMock = {
    getListingForRental: vi.fn(),
  };

  const operationsFacadeMock = {
    createAssignment: vi.fn(),
    cancelAssignment: vi.fn(),
    completeAssignment: vi.fn(),
    listStaffAssignments: vi.fn(),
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

  const service = new RentalApplicationsService(
    repositoryMock as unknown as RentalApplicationsRepository,
    contractsServiceMock as unknown as ContractsService,
    propertiesFacadeMock as unknown as PropertiesFacade,
    operationsFacadeMock as unknown as OperationsFacade,
    identityFacadeMock as unknown as IdentityFacade,
    viewingsServiceMock as unknown as ViewingsService,
    loggerMock as unknown as Logger,
  );

  return {
    service,
    fakeTx,
    repositoryMock,
    contractsServiceMock,
    propertiesFacadeMock,
    operationsFacadeMock,
    viewingsServiceMock,
  };
}

describe('RentalApplicationsService', () => {
  it('submits an application after verifying published listing, non-owner applicant, and pre-flight availability', async () => {
    const {
      service,
      repositoryMock,
      contractsServiceMock,
      propertiesFacadeMock,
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
    expect(result.applicant).toEqual({
      user_id: '10',
      display_name: 'Omar Hassan',
      profile_picture_url: null,
      rating_value: 4.8,
    });
  });

  it('enforces landlord ownership and withdraws with assignment and viewing cancellation', async () => {
    const {
      service,
      fakeTx,
      repositoryMock,
      operationsFacadeMock,
      viewingsServiceMock,
    } = createSut();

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

    repositoryMock.findApplicationAccessById.mockResolvedValueOnce(
      accessRecord({ status: 'landlord_approved', assignment_id: 90n }),
    );
    repositoryMock.updateStatus.mockResolvedValueOnce(
      applicationRecord({ status: 'withdrawn', assignment_id: 90n }),
    );

    const withdrawn = await service.withdrawApplication(APPLICANT, '77', {
      note: 'Found another place',
    });
    expect(withdrawn.status).toBe('withdrawn');
    expect(operationsFacadeMock.cancelAssignment).toHaveBeenCalledWith(
      {
        assignmentId: 90n,
        actorUserId: 10n,
        closureReason: 'Found another place',
      },
      fakeTx,
    );
    expect(
      viewingsServiceMock.cancelOpenViewingForApplication,
    ).toHaveBeenCalledWith(
      {
        applicationId: 77n,
        actorUserId: 10n,
        closureReason: 'Found another place',
      },
      fakeTx,
    );
  });

  it('gates moderator assignment on landlord_approved + unassigned and dispatches concernCode application', async () => {
    const { service, fakeTx, repositoryMock, operationsFacadeMock } =
      createSut();

    repositoryMock.findApplicationAccessById.mockResolvedValueOnce(
      accessRecord({ status: 'pending' }),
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

    repositoryMock.findApplicationAccessById.mockResolvedValueOnce(
      accessRecord({ status: 'landlord_approved', assignment_id: null }),
    );
    operationsFacadeMock.createAssignment.mockResolvedValueOnce({
      assignmentId: 90n,
    });
    repositoryMock.setAssignmentId.mockResolvedValueOnce(
      applicationRecord({ status: 'landlord_approved', assignment_id: 90n }),
    );

    const assigned = await service.assignApplication(MODERATOR, '77', {
      staff_id: '30',
      priority: 'high',
      notes: 'Verify lease details',
    });

    expect(assigned.assignment_id).toBe('90');
    expect(operationsFacadeMock.createAssignment).toHaveBeenCalledWith(
      {
        staffId: 30n,
        concernCode: 'application',
        actorUserId: 2n,
        assignedByModId: 2n,
        priority: 'high',
        notes: 'Verify lease details',
      },
      fakeTx,
    );
  });

  it('atomically approves application, creates active contract with defaults, and completes assignment', async () => {
    const {
      service,
      fakeTx,
      repositoryMock,
      contractsServiceMock,
      propertiesFacadeMock,
      operationsFacadeMock,
      viewingsServiceMock,
    } = createSut();

    repositoryMock.findApplicationAccessById.mockResolvedValueOnce(
      accessRecord({
        status: 'landlord_approved',
        assignment_id: 90n,
        staff_assignments: { assignment_id: 90n, staff_id: 30n },
      }),
    );
    await expect(
      service.staffApprove(OTHER_STAFF, '77', {}),
    ).rejects.toMatchObject({
      code: 'APPLICATION_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    const baseAccess = accessRecord({
      status: 'landlord_approved',
      assignment_id: 90n,
      staff_assignments: { assignment_id: 90n, staff_id: 30n },
    });
    repositoryMock.findApplicationAccessById.mockResolvedValueOnce({
      ...baseAccess,
      listings: {
        ...baseAccess.listings,
        rules: 'No pets allowed',
      },
    });
    repositoryMock.updateStatus.mockResolvedValueOnce(
      applicationRecord({ status: 'approved', assignment_id: 90n }),
    );
    contractsServiceMock.createContractForApprovedApplication.mockResolvedValueOnce(
      {
        id: 100n,
        status: 'active',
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
      },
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
    expect(
      contractsServiceMock.createContractForApprovedApplication,
    ).toHaveBeenCalledWith(
      {
        rentalApplicationId: 77n,
        plannedStart: new Date('2027-02-01T00:00:00.000Z'),
        plannedEnd: new Date('2027-07-01T00:00:00.000Z'),
        depositAmount: 12000,
        agreedRent: 12000,
        contractTerms: 'No pets allowed',
        actorUserId: 30n,
        note: 'All checks passed',
      },
      fakeTx,
    );
    expect(operationsFacadeMock.completeAssignment).toHaveBeenCalledWith(
      {
        assignmentId: 90n,
        actorUserId: 30n,
        outcomeSummary: 'All checks passed',
      },
      fakeTx,
    );
    expect(
      viewingsServiceMock.cancelOpenViewingForApplication,
    ).toHaveBeenCalledWith(
      {
        applicationId: 77n,
        actorUserId: 30n,
        closureReason: 'All checks passed',
      },
      fakeTx,
    );

    // Propagates 409 LISTING_UNAVAILABLE when trigger rejects overlapping contract
    repositoryMock.findApplicationAccessById.mockResolvedValueOnce(
      accessRecord({
        status: 'landlord_approved',
        assignment_id: 90n,
        staff_assignments: { assignment_id: 90n, staff_id: 30n },
      }),
    );
    propertiesFacadeMock.getListingForRental.mockResolvedValueOnce({
      listingId: '50',
      rules: null,
    });
    repositoryMock.updateStatus.mockResolvedValueOnce(
      applicationRecord({ status: 'approved', assignment_id: 90n }),
    );
    contractsServiceMock.createContractForApprovedApplication.mockRejectedValueOnce(
      DomainError.conflict('LISTING_UNAVAILABLE', 'Unavailable'),
    );

    await expect(service.staffApprove(STAFF, '77', {})).rejects.toMatchObject({
      code: 'LISTING_UNAVAILABLE',
      category: 'CONFLICT',
    });
  });

  it('refuses landlord_approved application on staff refusal and cancels linked assignment and viewing', async () => {
    const {
      service,
      fakeTx,
      repositoryMock,
      operationsFacadeMock,
      viewingsServiceMock,
    } = createSut();

    repositoryMock.findApplicationAccessById.mockResolvedValueOnce(
      accessRecord({
        status: 'landlord_approved',
        assignment_id: 90n,
        staff_assignments: { assignment_id: 90n, staff_id: 30n },
      }),
    );
    repositoryMock.updateStatus.mockResolvedValueOnce(
      applicationRecord({ status: 'refused', assignment_id: 90n }),
    );

    const refused = await service.staffRefuse(STAFF, '77', {
      note: 'Incomplete documents',
    });
    expect(refused.status).toBe('refused');
    expect(operationsFacadeMock.cancelAssignment).toHaveBeenCalledWith(
      {
        assignmentId: 90n,
        actorUserId: 30n,
        closureReason: 'Incomplete documents',
      },
      fakeTx,
    );
    expect(
      viewingsServiceMock.cancelOpenViewingForApplication,
    ).toHaveBeenCalledWith(
      {
        applicationId: 77n,
        actorUserId: 30n,
        closureReason: 'Incomplete documents',
      },
      fakeTx,
    );
  });
});
