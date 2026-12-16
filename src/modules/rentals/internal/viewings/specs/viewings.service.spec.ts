import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import type { IdentityFacade } from '../../../../identity/identity.facade.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { OperationsFacade } from '../../../../operations/operations.facade.js';
import type { PropertiesFacade } from '../../../../properties/properties.facade.js';
import type { ViewingsRepository } from '../viewings.repository.js';
import { ViewingsService } from '../viewings.service.js';
import type {
  ViewingAccessRecord,
  ViewingRequestRecord,
} from '../viewings.types.js';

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

function viewingRecord(
  overrides: Partial<ViewingRequestRecord> = {},
): ViewingRequestRecord {
  const ts = new Date('2027-01-01T00:00:00.000Z');
  return {
    id: 101n,
    assignment_id: null,
    status: 'pending',
    rental_application_id: 77n,
    requested_time: new Date('2027-02-01T10:00:00.000Z'),
    note: 'Morning preferred',
    created_at: ts,
    updated_at: ts,
    rental_applications: {
      id: 77n,
      user_id: 10n,
      listing_id: 50n,
      listings: {
        apartment_id: 40n,
        apartments: {
          landlord_id: 20n,
        },
      },
    },
    viewing_appointments: null,
    ...overrides,
  };
}

function accessRecord(
  overrides: Partial<ViewingAccessRecord> = {},
): ViewingAccessRecord {
  const base = viewingRecord();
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
    findApplicationForViewing: vi.fn(),
    createViewingRequest: vi.fn(),
    findViewingById: vi.fn(),
    findViewingAccessById: vi.fn(),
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
    getListingViewingDetailsByIds: vi.fn().mockResolvedValue(
      new Map([
        [
          '50',
          {
            listingId: '50',
            apartmentId: '40',
            landlordId: '20',
            roomNumber: null,
            rentalMode: 'whole',
            listingStatus: 'published',
            city: 'Cairo',
            neighborhood: 'Maadi',
            streetAddress: '10 Nile St',
            floorNumber: 3,
          },
        ],
      ]),
    ),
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

  const loggerMock = {
    log: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };

  const service = new ViewingsService(
    repositoryMock as unknown as ViewingsRepository,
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
  };
}

describe('ViewingsService', () => {
  it('requests a viewing only when caller owns application in pending or landlord_approved status', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.findApplicationForViewing.mockResolvedValueOnce({
      id: 77n,
      user_id: 99n,
      status: 'pending',
    });
    await expect(
      service.requestViewing(APPLICANT, '77', {
        requested_time: '2027-02-01T10:00:00.000Z',
      }),
    ).rejects.toMatchObject({
      code: 'APPLICATION_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    repositoryMock.findApplicationForViewing.mockResolvedValueOnce({
      id: 77n,
      user_id: 10n,
      status: 'refused',
    });
    await expect(
      service.requestViewing(APPLICANT, '77', {
        requested_time: '2027-02-01T10:00:00.000Z',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_APPLICATION_STATUS',
      category: 'CONFLICT',
    });

    repositoryMock.findApplicationForViewing.mockResolvedValueOnce({
      id: 77n,
      user_id: 10n,
      status: 'landlord_approved',
    });
    repositoryMock.createViewingRequest.mockResolvedValueOnce(viewingRecord());

    const res = await service.requestViewing(APPLICANT, '77', {
      requested_time: '2027-02-01T10:00:00.000Z',
      note: 'Morning preferred',
    });

    expect(res.request_id).toBe('101');
    expect(res.listing?.street_address).toBe('10 Nile St');
    expect(res.applicant?.display_name).toBe('Omar Hassan');
  });

  it('cancels viewing, open appointment, and linked assignment atomically', async () => {
    const { service, fakeTx, repositoryMock, operationsFacadeMock } =
      createSut();

    repositoryMock.findViewingAccessById.mockResolvedValueOnce(
      accessRecord({
        status: 'approved',
        assignment_id: 55n,
        viewing_appointments: {
          request_id: 101n,
          scheduled_start: new Date('2027-02-02T10:00:00.000Z'),
          scheduled_end: new Date('2027-02-02T11:00:00.000Z'),
          outcome: null,
          note: null,
          created_at: new Date('2027-01-01T00:00:00.000Z'),
          updated_at: new Date('2027-01-01T00:00:00.000Z'),
        },
      }),
    );
    repositoryMock.updateStatus.mockResolvedValueOnce(
      viewingRecord({ status: 'cancelled', assignment_id: 55n }),
    );
    repositoryMock.findViewingById.mockResolvedValueOnce(
      viewingRecord({
        status: 'cancelled',
        assignment_id: 55n,
        viewing_appointments: {
          request_id: 101n,
          scheduled_start: new Date('2027-02-02T10:00:00.000Z'),
          scheduled_end: new Date('2027-02-02T11:00:00.000Z'),
          outcome: 'cancelled',
          note: 'Cannot attend',
          created_at: new Date('2027-01-01T00:00:00.000Z'),
          updated_at: new Date('2027-01-02T00:00:00.000Z'),
        },
      }),
    );

    const res = await service.cancelViewing(APPLICANT, '101', {
      note: 'Cannot attend',
    });

    expect(res.status).toBe('cancelled');
    expect(res.appointment?.outcome).toBe('cancelled');
    expect(repositoryMock.cancelAppointmentIfOpen).toHaveBeenCalledWith(
      101n,
      'Cannot attend',
      fakeTx,
    );
    expect(operationsFacadeMock.cancelAssignment).toHaveBeenCalledWith(
      {
        assignmentId: 55n,
        actorUserId: 10n,
        closureReason: 'Cannot attend',
      },
      fakeTx,
    );
  });

  it('handles landlord approve/refuse and moderation assignment with concernCode viewing', async () => {
    const { service, fakeTx, repositoryMock, operationsFacadeMock } =
      createSut();

    repositoryMock.findViewingAccessById.mockResolvedValueOnce(
      accessRecord({ status: 'pending' }),
    );
    repositoryMock.updateStatus.mockResolvedValueOnce(
      viewingRecord({ status: 'landlord_approved' }),
    );

    const approved = await service.landlordApprove(LANDLORD, '101', {
      note: 'Ok',
    });
    expect(approved.status).toBe('landlord_approved');

    repositoryMock.findViewingAccessById.mockResolvedValueOnce(
      accessRecord({ status: 'landlord_approved', assignment_id: null }),
    );
    operationsFacadeMock.createAssignment.mockResolvedValueOnce({
      assignmentId: 55n,
    });
    repositoryMock.setAssignmentId.mockResolvedValueOnce(
      viewingRecord({ status: 'landlord_approved', assignment_id: 55n }),
    );

    const assigned = await service.assignViewing(MODERATOR, '101', {
      staff_id: '30',
      priority: 'high',
      notes: 'Bring keys',
    });
    expect(assigned.assignment_id).toBe('55');
    expect(operationsFacadeMock.createAssignment).toHaveBeenCalledWith(
      expect.objectContaining({
        staffId: 30n,
        concernCode: 'viewing',
        assignedByModId: 2n,
        priority: 'high',
      }),
      fakeTx,
    );
  });

  it('enforces staff assignment ownership, schedules viewing, records outcomes, and syncs application cancellation', async () => {
    const { service, fakeTx, repositoryMock, operationsFacadeMock } =
      createSut();

    repositoryMock.findViewingAccessById.mockResolvedValueOnce(
      accessRecord({
        status: 'landlord_approved',
        assignment_id: 55n,
        staff_assignments: { assignment_id: 55n, staff_id: 30n },
      }),
    );
    await expect(
      service.scheduleViewing(OTHER_STAFF, '101', {
        scheduled_start: '2027-02-02T10:00:00.000Z',
        scheduled_end: '2027-02-02T11:00:00.000Z',
      }),
    ).rejects.toMatchObject({
      code: 'VIEWING_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    repositoryMock.findViewingAccessById.mockResolvedValueOnce(
      accessRecord({
        status: 'approved',
        assignment_id: 55n,
        staff_assignments: { assignment_id: 55n, staff_id: 30n },
      }),
    );
    repositoryMock.recordOutcome.mockResolvedValueOnce(
      viewingRecord({ status: 'approved', assignment_id: 55n }),
    );

    await service.recordViewingOutcome(STAFF, '101', {
      outcome: 'no_show',
      note: 'Late by 30m',
    });
    expect(operationsFacadeMock.completeAssignment).toHaveBeenCalledWith(
      {
        assignmentId: 55n,
        actorUserId: 30n,
        outcomeSummary: 'Applicant no-show: Late by 30m',
      },
      fakeTx,
    );

    repositoryMock.cancelOpenViewingForApplication.mockResolvedValueOnce({
      id: 101n,
      assignment_id: 55n,
      status: 'approved',
      viewing_appointments: { request_id: 101n, outcome: null },
    });

    await service.cancelOpenViewingForApplication(
      {
        applicationId: 77n,
        actorUserId: 10n,
        closureReason: 'Application withdrawn',
      },
      fakeTx,
    );
    expect(operationsFacadeMock.cancelAssignment).toHaveBeenCalledWith(
      {
        assignmentId: 55n,
        actorUserId: 10n,
        closureReason: 'Application withdrawn',
      },
      fakeTx,
    );
  });
});
