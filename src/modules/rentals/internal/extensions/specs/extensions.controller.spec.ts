import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type {
  AssignExtensionDto,
  CreateExtensionDto,
  ExtensionDecisionNoteDto,
  ListLandlordExtensionsQueryDto,
  ListModerationExtensionsQueryDto,
  ListMyExtensionsQueryDto,
  ListStaffExtensionsQueryDto,
} from '../dto/extensions.dto.js';
import { ExtensionsController } from '../extensions.controller.js';
import type { ExtensionsService } from '../extensions.service.js';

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

function createSut() {
  const serviceMock = {
    submitExtension: vi.fn(),
    listMyExtensions: vi.fn(),
    getExtensionById: vi.fn(),
    withdrawExtension: vi.fn(),
    listLandlordExtensions: vi.fn(),
    landlordApprove: vi.fn(),
    landlordRefuse: vi.fn(),
    listModerationExtensions: vi.fn(),
    assignExtension: vi.fn(),
    listStaffExtensions: vi.fn(),
    staffApprove: vi.fn(),
    staffRefuse: vi.fn(),
  };

  return {
    controller: new ExtensionsController(
      serviceMock as unknown as ExtensionsService,
    ),
    serviceMock,
  };
}

describe('ExtensionsController', () => {
  it('delegates tenant extension endpoints to ExtensionsService', async () => {
    const { controller, serviceMock } = createSut();
    const createDto = {
      requested_end: '2027-09-01T00:00:00.000Z',
    } as CreateExtensionDto;
    const myQuery = { limit: 20 } as ListMyExtensionsQueryDto;
    const noteDto = { note: 'Cancelled' } as ExtensionDecisionNoteDto;

    await controller.submitExtension(TENANT, { contractId: '100' }, createDto);
    await controller.listMyExtensions(TENANT, myQuery);
    await controller.getExtensionById(TENANT, { requestId: '501' });
    await controller.withdrawExtension(TENANT, { requestId: '501' }, noteDto);

    expect(serviceMock.submitExtension).toHaveBeenCalledWith(
      TENANT,
      '100',
      createDto,
    );
    expect(serviceMock.listMyExtensions).toHaveBeenCalledWith(TENANT, myQuery);
    expect(serviceMock.getExtensionById).toHaveBeenCalledWith(TENANT, '501');
    expect(serviceMock.withdrawExtension).toHaveBeenCalledWith(
      TENANT,
      '501',
      noteDto,
    );
  });

  it('delegates landlord and moderation extension endpoints to ExtensionsService', async () => {
    const { controller, serviceMock } = createSut();
    const landlordQuery = { limit: 20 } as ListLandlordExtensionsQueryDto;
    const modQuery = { limit: 20 } as ListModerationExtensionsQueryDto;
    const noteDto = { note: 'Approved' } as ExtensionDecisionNoteDto;
    const assignDto = {
      staff_id: '30',
      priority: 'normal',
    } as AssignExtensionDto;

    await controller.listLandlordExtensions(LANDLORD, landlordQuery);
    await controller.landlordApprove(LANDLORD, { requestId: '501' }, noteDto);
    await controller.landlordRefuse(LANDLORD, { requestId: '501' }, noteDto);
    await controller.listModerationExtensions(modQuery);
    await controller.assignExtension(
      MODERATOR,
      { requestId: '501' },
      assignDto,
    );

    expect(serviceMock.listLandlordExtensions).toHaveBeenCalledWith(
      LANDLORD,
      landlordQuery,
    );
    expect(serviceMock.landlordApprove).toHaveBeenCalledWith(
      LANDLORD,
      '501',
      noteDto,
    );
    expect(serviceMock.landlordRefuse).toHaveBeenCalledWith(
      LANDLORD,
      '501',
      noteDto,
    );
    expect(serviceMock.listModerationExtensions).toHaveBeenCalledWith(modQuery);
    expect(serviceMock.assignExtension).toHaveBeenCalledWith(
      MODERATOR,
      '501',
      assignDto,
    );
  });

  it('delegates staff queue and final decision extension endpoints to ExtensionsService', async () => {
    const { controller, serviceMock } = createSut();
    const staffQuery = { limit: 20 } as ListStaffExtensionsQueryDto;
    const noteDto = { note: 'Verified' } as ExtensionDecisionNoteDto;

    await controller.listStaffExtensions(STAFF, staffQuery);
    await controller.staffApprove(STAFF, { requestId: '501' }, noteDto);
    await controller.staffRefuse(STAFF, { requestId: '501' }, noteDto);

    expect(serviceMock.listStaffExtensions).toHaveBeenCalledWith(
      STAFF,
      staffQuery,
    );
    expect(serviceMock.staffApprove).toHaveBeenCalledWith(
      STAFF,
      '501',
      noteDto,
    );
    expect(serviceMock.staffRefuse).toHaveBeenCalledWith(STAFF, '501', noteDto);
  });
});
