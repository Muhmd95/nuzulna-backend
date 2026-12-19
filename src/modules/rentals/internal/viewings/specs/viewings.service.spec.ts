import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import { NOTIFICATION_EVENTS } from '../../../../../platform/notifications/notification-events.types.js';
import type { NotificationEventPublisher } from '../../../../../platform/notifications/notification-event.publisher.js';
import type { IdentityFacade } from '../../../../identity/identity.facade.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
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
    findMyViewingsKeyset: vi.fn(),
    findLandlordViewingsKeyset: vi.fn(),
    findModerationViewingsKeyset: vi.fn(),
    findStaffViewingsKeyset: vi.fn(),
    updateStatus: vi.fn(),
    scheduleAppointment: vi.fn(),
    assignViewingAtomic: vi.fn(),
    closeViewingAtomic: vi.fn(),
    cancelOpenViewingForApplicationAtomic: vi.fn(),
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

  const service = new ViewingsService(
    repositoryMock as unknown as ViewingsRepository,
    propertiesFacadeMock as unknown as PropertiesFacade,
    identityFacadeMock as unknown as IdentityFacade,
    loggerMock as unknown as Logger,
    notificationEventsMock as unknown as NotificationEventPublisher,
  );

  return {
    service,
    fakeTx,
    repositoryMock,
    propertiesFacadeMock,
    notificationEventsMock,
  };
}

describe('ViewingsService', () => {
  it('requests a viewing only when caller owns application in pending or landlord_approved status', async () => {
    const { service, repositoryMock, notificationEventsMock } = createSut();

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
    expect(notificationEventsMock.publish).toHaveBeenCalledWith(
      NOTIFICATION_EVENTS.VIEWING_REQUESTED,
      {
        viewingId: '101',
        landlordId: '20',
      },
    );
    expect(res.listing?.street_address).toBe('10 Nile St');
    expect(res.applicant?.display_name).toBe('Omar Hassan');
  });

  it('cancels viewing atomically via rentals_close_viewing', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.closeViewingAtomic.mockResolvedValueOnce({
      user_id: 10n,
      listing_id: 50n,
      assignment_id: 55n,
    });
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
    expect(repositoryMock.closeViewingAtomic).toHaveBeenCalledWith({
      requestId: 101n,
      actorUserId: 10n,
      isModOrAdmin: false,
      action: 'cancel',
      note: 'Cannot attend',
    });
  });

  it('handles landlord approve and moderation assignment via rentals_assign_viewing', async () => {
    const { service, repositoryMock } = createSut();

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

    repositoryMock.assignViewingAtomic.mockResolvedValueOnce({
      user_id: 10n,
      listing_id: 50n,
      assignment_id: 55n,
    });
    repositoryMock.findViewingById.mockResolvedValueOnce(
      viewingRecord({ status: 'landlord_approved', assignment_id: 55n }),
    );

    const assigned = await service.assignViewing(MODERATOR, '101', {
      staff_id: '30',
      priority: 'high',
      notes: 'Bring keys',
    });
    expect(assigned.assignment_id).toBe('55');
    expect(repositoryMock.assignViewingAtomic).toHaveBeenCalledWith({
      requestId: 101n,
      staffId: 30n,
      assignedByModId: 2n,
      actorUserId: 2n,
      priority: 'high',
      notes: 'Bring keys',
    });
  });

  it('enforces staff assignment ownership, records outcomes atomically, and syncs application cancellation', async () => {
    const { service, fakeTx, repositoryMock } = createSut();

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

    repositoryMock.closeViewingAtomic.mockResolvedValueOnce({
      user_id: 10n,
      listing_id: 50n,
      assignment_id: 55n,
    });
    repositoryMock.findViewingById.mockResolvedValueOnce(
      viewingRecord({ status: 'approved', assignment_id: 55n }),
    );

    await service.recordViewingOutcome(STAFF, '101', {
      outcome: 'no_show',
      note: 'Late by 30m',
    });
    expect(repositoryMock.closeViewingAtomic).toHaveBeenCalledWith({
      requestId: 101n,
      actorUserId: 30n,
      isModOrAdmin: false,
      action: 'outcome',
      outcome: 'no_show',
      note: 'Late by 30m',
    });

    await service.cancelOpenViewingForApplication(
      {
        applicationId: 77n,
        actorUserId: 10n,
        closureReason: 'Application withdrawn',
      },
      fakeTx,
    );
    expect(
      repositoryMock.cancelOpenViewingForApplicationAtomic,
    ).toHaveBeenCalledWith(
      {
        applicationId: 77n,
        actorUserId: 10n,
        closureReason: 'Application withdrawn',
      },
      fakeTx,
    );
  });
});
