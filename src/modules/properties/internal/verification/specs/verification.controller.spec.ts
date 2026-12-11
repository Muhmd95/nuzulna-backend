import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type {
  AssignVerificationDto,
  CancelVerificationRequestDto,
  CreateVerificationRequestDto,
  ListApartmentVerificationRequestsQueryDto,
  ListModerationVerificationRequestsQueryDto,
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

function createSut() {
  const serviceMock = {
    createVerificationRequest: vi.fn(),
    listApartmentVerificationRequests: vi.fn(),
    getVerificationRequestById: vi.fn(),
    cancelVerificationRequest: vi.fn(),
    listModerationVerificationRequests: vi.fn(),
    assignVerificationRequest: vi.fn(),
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
      limit: 25,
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
      limit: 25,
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
});
