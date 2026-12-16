import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type {
  AssignVerificationDto,
  CancelVerificationRequestDto,
  CreateVerificationRequestDto,
  ListApartmentVerificationRequestsQueryDto,
  ListModerationVerificationRequestsQueryDto,
  ListStaffVerificationRequestsQueryDto,
  RejectVerificationRequestDto,
  VerifyApartmentDto,
} from '../dto/verification.dto.js';
import { VerificationController } from '../verification.controller.js';
import type { VerificationService } from '../verification.service.js';

const LANDLORD: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'landlord',
  roles: ['landlord'],
};

const MODERATOR: AuthenticatedUser = {
  userId: '2',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'moderator',
  roles: ['moderator'],
};

const STAFF: AuthenticatedUser = {
  userId: '18',
  sessionId: '33333333-3333-4333-8333-333333333333',
  roleType: 'staff',
  roles: ['staff'],
};

function createSut() {
  const serviceMock = {
    createVerificationRequest: vi.fn(),
    listApartmentVerificationRequests: vi.fn(),
    getVerificationRequestById: vi.fn(),
    cancelVerificationRequest: vi.fn(),
    listModerationVerificationRequests: vi.fn(),
    assignVerificationRequest: vi.fn(),
    listStaffVerificationRequests: vi.fn(),
    getStaffVerificationRequestById: vi.fn(),
    verifyVerificationRequest: vi.fn(),
    rejectVerificationRequest: vi.fn(),
    listApartmentVerifications: vi.fn(),
    getLatestApartmentVerification: vi.fn(),
  };

  return {
    controller: new VerificationController(
      serviceMock as unknown as VerificationService,
    ),
    serviceMock,
  };
}

describe('VerificationController', () => {
  it('delegates landlord and request lifecycle endpoints to VerificationService', async () => {
    const { controller, serviceMock } = createSut();
    const createDto = { notes: 'Ring bell' } as CreateVerificationRequestDto;
    const listQuery = {
      limit: 20,
    } as ListApartmentVerificationRequestsQueryDto;
    const cancelDto = {
      cancel_reason: 'Withdrawn',
    } as CancelVerificationRequestDto;

    await controller.createVerificationRequest(
      LANDLORD,
      { apartmentId: '50' },
      createDto,
    );
    await controller.listApartmentVerificationRequests(
      MODERATOR,
      { apartmentId: '50' },
      listQuery,
    );
    await controller.getVerificationRequestById(LANDLORD, { requestId: '101' });
    await controller.cancelVerificationRequest(
      LANDLORD,
      { requestId: '101' },
      cancelDto,
    );

    expect(serviceMock.createVerificationRequest).toHaveBeenCalledWith(
      LANDLORD,
      '50',
      createDto,
    );
    expect(serviceMock.listApartmentVerificationRequests).toHaveBeenCalledWith(
      MODERATOR,
      '50',
      listQuery,
    );
    expect(serviceMock.getVerificationRequestById).toHaveBeenCalledWith(
      LANDLORD,
      '101',
    );
    expect(serviceMock.cancelVerificationRequest).toHaveBeenCalledWith(
      LANDLORD,
      '101',
      cancelDto,
    );
  });

  it('delegates moderation queue and assign endpoints to VerificationService', async () => {
    const { controller, serviceMock } = createSut();
    const modQuery = {
      status: 'pending',
      limit: 20,
    } as ListModerationVerificationRequestsQueryDto;
    const assignDto = {
      staff_id: '18',
      priority: 'high',
    } as AssignVerificationDto;

    await controller.listModerationVerificationRequests(MODERATOR, modQuery);
    await controller.assignVerificationRequest(
      MODERATOR,
      { requestId: '101' },
      assignDto,
    );

    expect(serviceMock.listModerationVerificationRequests).toHaveBeenCalledWith(
      MODERATOR,
      modQuery,
    );
    expect(serviceMock.assignVerificationRequest).toHaveBeenCalledWith(
      MODERATOR,
      '101',
      assignDto,
    );
  });

  it('delegates /staff verification endpoints to VerificationService', async () => {
    const { controller, serviceMock } = createSut();
    const staffQuery = {
      status: 'assigned',
      limit: 20,
    } as ListStaffVerificationRequestsQueryDto;
    const verifyDto = { findings: 'OK' } as VerifyApartmentDto;
    const rejectDto = { reason: 'Incomplete' } as RejectVerificationRequestDto;

    await controller.listStaffVerificationRequests(STAFF, staffQuery);
    await controller.getStaffVerificationRequestById(STAFF, {
      requestId: '101',
    });
    await controller.verifyVerificationRequest(
      STAFF,
      { requestId: '101' },
      verifyDto,
    );
    await controller.rejectVerificationRequest(
      STAFF,
      { requestId: '101' },
      rejectDto,
    );

    expect(serviceMock.listStaffVerificationRequests).toHaveBeenCalledWith(
      STAFF,
      staffQuery,
    );
    expect(serviceMock.getStaffVerificationRequestById).toHaveBeenCalledWith(
      STAFF,
      '101',
    );
    expect(serviceMock.verifyVerificationRequest).toHaveBeenCalledWith(
      STAFF,
      '101',
      verifyDto,
    );
    expect(serviceMock.rejectVerificationRequest).toHaveBeenCalledWith(
      STAFF,
      '101',
      rejectDto,
    );
  });

  it('delegates apartment verified record reads to VerificationService', async () => {
    const { controller, serviceMock } = createSut();

    await controller.listApartmentVerifications(STAFF, { apartmentId: '50' });
    await controller.getLatestApartmentVerification(STAFF, {
      apartmentId: '50',
    });

    expect(serviceMock.listApartmentVerifications).toHaveBeenCalledWith(
      STAFF,
      '50',
    );
    expect(serviceMock.getLatestApartmentVerification).toHaveBeenCalledWith(
      STAFF,
      '50',
    );
  });
});
