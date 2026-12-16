import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import { ContractsController } from '../contracts.controller.js';
import type { ContractsService } from '../contracts.service.js';
import type {
  CancelContractDto,
  CheckAvailabilityQueryDto,
  CompleteContractDto,
  ListContractEventsQueryDto,
  ListContractsQueryDto,
  ListMyContractsQueryDto,
} from '../dto/contracts.dto.js';

const TENANT: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'standard',
  roles: ['standard'],
};

const STAFF: AuthenticatedUser = {
  userId: '30',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'staff',
  roles: ['staff'],
};

const ADMIN: AuthenticatedUser = {
  userId: '1',
  sessionId: '33333333-3333-4333-8333-333333333333',
  roleType: 'admin',
  roles: ['admin'],
};

function createSut() {
  const serviceMock = {
    checkListingAvailability: vi.fn(),
    listMyContracts: vi.fn(),
    listContracts: vi.fn(),
    getContractById: vi.fn(),
    listContractEvents: vi.fn(),
    completeContract: vi.fn(),
    cancelContract: vi.fn(),
    deleteContract: vi.fn(),
  };

  return {
    controller: new ContractsController(
      serviceMock as unknown as ContractsService,
    ),
    serviceMock,
  };
}

describe('ContractsController', () => {
  it('delegates availability and contract read endpoints to ContractsService', async () => {
    const { controller, serviceMock } = createSut();
    const availQuery = {
      start: '2027-02-01T00:00:00.000Z',
      end: '2027-06-01T00:00:00.000Z',
    } as CheckAvailabilityQueryDto;
    const myQuery = { limit: 25 } as ListMyContractsQueryDto;
    const opsQuery = { status: 'active', limit: 25 } as ListContractsQueryDto;
    const eventsQuery = { limit: 25 } as ListContractEventsQueryDto;

    await controller.checkListingAvailability({ listingId: '50' }, availQuery);
    await controller.listMyContracts(TENANT, myQuery);
    await controller.listContracts(opsQuery);
    await controller.getContractById(TENANT, { contractId: '100' });
    await controller.listContractEvents(
      TENANT,
      { contractId: '100' },
      eventsQuery,
    );

    expect(serviceMock.checkListingAvailability).toHaveBeenCalledWith(
      '50',
      availQuery,
    );
    expect(serviceMock.listMyContracts).toHaveBeenCalledWith(TENANT, myQuery);
    expect(serviceMock.listContracts).toHaveBeenCalledWith(opsQuery);
    expect(serviceMock.getContractById).toHaveBeenCalledWith(TENANT, '100');
    expect(serviceMock.listContractEvents).toHaveBeenCalledWith(
      TENANT,
      '100',
      eventsQuery,
    );
  });

  it('delegates contract lifecycle mutations to ContractsService', async () => {
    const { controller, serviceMock } = createSut();
    const completeDto = { note: 'Clean handover' } as CompleteContractDto;
    const cancelDto = { note: 'Mutual termination' } as CancelContractDto;

    await controller.completeContract(
      STAFF,
      { contractId: '100' },
      completeDto,
    );
    await controller.cancelContract(STAFF, { contractId: '100' }, cancelDto);
    await controller.deleteContract(ADMIN, { contractId: '100' });

    expect(serviceMock.completeContract).toHaveBeenCalledWith(
      STAFF,
      '100',
      completeDto,
    );
    expect(serviceMock.cancelContract).toHaveBeenCalledWith(
      STAFF,
      '100',
      cancelDto,
    );
    expect(serviceMock.deleteContract).toHaveBeenCalledWith(ADMIN, '100');
  });
});
