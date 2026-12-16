import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { ExtensionsRepository } from '../extensions.repository.js';

describe('ExtensionsRepository', () => {
  const requestedEnd = new Date('2027-09-01T00:00:00.000Z');

  it('creates extension request and logs extension_requested contract event atomically', async () => {
    const createExtension = vi
      .fn()
      .mockResolvedValue({ request_id: 501n, status: 'pending' });
    const createEvent = vi.fn().mockResolvedValue({ event_id: 901n });
    const fakeTx = {
      extension_requests: { create: createExtension },
      contract_events: { create: createEvent },
    };

    const repo = new ExtensionsRepository({
      $transaction: vi.fn(
        async (callback: (tx: typeof fakeTx) => Promise<unknown>) =>
          callback(fakeTx),
      ),
    } as unknown as PrismaService);

    const created = await repo.createExtensionRequest({
      contractId: 100n,
      requestedEnd,
      actorUserId: 10n,
      note: 'Summer term extension',
    });

    expect(created).toEqual({ request_id: 501n, status: 'pending' });
    expect(createExtension).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          contract_id: 100n,
          requested_end: requestedEnd,
          status: 'pending',
          assignment_id: null,
          note: 'Summer term extension',
        },
      }),
    );
    expect(createEvent).toHaveBeenCalledWith({
      data: {
        contract_id: 100n,
        event_type: 'extension_requested',
        actor_user_id: 10n,
        note: 'Summer term extension',
      },
    });
  });

  it('paginates keyset feeds with take + 1 and short-circuits empty assignmentIds', async () => {
    const t1 = new Date('2027-01-03T00:00:00.000Z');
    const t2 = new Date('2027-01-02T00:00:00.000Z');
    const t3 = new Date('2027-01-01T00:00:00.000Z');

    const findMany = vi.fn().mockResolvedValue([
      { request_id: 3n, created_at: t1 },
      { request_id: 2n, created_at: t2 },
      { request_id: 1n, created_at: t3 },
    ]);

    const repo = new ExtensionsRepository({
      extension_requests: { findMany },
    } as unknown as PrismaService);

    const page = await repo.findMyExtensionsKeyset({
      userId: 10n,
      limit: 2,
    });
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toEqual({ afterCreatedAt: t2, afterId: 2n });

    await repo.findStaffExtensionsKeyset({
      staffId: 30n,
      limit: 25,
    });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          staff_assignments: {
            is: { staff_id: 30n, concern_code: 'extension' },
          },
        },
      }),
    );
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('guards status transitions and assignment attachment atomically', async () => {
    const updateMany = vi
      .fn()
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    const findUnique = vi
      .fn()
      .mockResolvedValueOnce({ status: 'approved' })
      .mockResolvedValueOnce({ status: 'pending', assignment_id: null });
    const findUniqueOrThrow = vi
      .fn()
      .mockResolvedValue({ request_id: 501n, status: 'landlord_approved' });

    const repo = new ExtensionsRepository({
      extension_requests: { updateMany, findUnique, findUniqueOrThrow },
    } as unknown as PrismaService);

    await expect(
      repo.updateStatus({
        requestId: 501n,
        expectedStatus: 'pending',
        nextStatus: 'landlord_approved',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_EXTENSION_TRANSITION',
      category: 'CONFLICT',
    });

    await expect(
      repo.updateStatus({
        requestId: 501n,
        expectedStatus: 'pending',
        nextStatus: 'landlord_approved',
      }),
    ).resolves.toMatchObject({ request_id: 501n, status: 'landlord_approved' });
  });

  it('calls atomic extension PG functions and maps P0001 and 23P01 errors', async () => {
    const $queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ tenant_user_id: 10n, assignment_id: 90n }])
      .mockResolvedValueOnce([
        { tenant_user_id: 10n, contract_id: 100n, assignment_id: 90n },
      ])
      .mockResolvedValueOnce([{ tenant_user_id: 10n, contract_id: 100n }])
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: 'P0001',
              originalMessage: 'EXTENSION_NOT_LANDLORD_APPROVED',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23P01',
              constraint: 'trg_contracts_enforce_availability',
            },
          },
        },
      });

    const repo = new ExtensionsRepository({
      $queryRaw,
    } as unknown as PrismaService);

    await expect(
      repo.assignExtensionAtomic({
        requestId: 501n,
        staffId: 30n,
        assignedByModId: 2n,
        actorUserId: 2n,
        priority: 'normal',
      }),
    ).resolves.toEqual({ tenant_user_id: 10n, assignment_id: 90n });

    await expect(
      repo.closeExtensionAtomic({
        requestId: 501n,
        actorUserId: 10n,
        isModOrAdmin: false,
        action: 'withdraw',
      }),
    ).resolves.toEqual({
      tenant_user_id: 10n,
      contract_id: 100n,
      assignment_id: 90n,
    });

    await expect(
      repo.approveExtensionAtomic({
        requestId: 501n,
        actorUserId: 30n,
        isModOrAdmin: false,
      }),
    ).resolves.toEqual({ tenant_user_id: 10n, contract_id: 100n });

    await expect(
      repo.assignExtensionAtomic({
        requestId: 501n,
        staffId: 30n,
        actorUserId: 2n,
        priority: 'normal',
      }),
    ).rejects.toMatchObject({
      code: 'EXTENSION_NOT_LANDLORD_APPROVED',
      category: 'CONFLICT',
    });

    await expect(
      repo.approveExtensionAtomic({
        requestId: 501n,
        actorUserId: 30n,
        isModOrAdmin: false,
      }),
    ).rejects.toMatchObject({
      code: 'LISTING_UNAVAILABLE',
      category: 'CONFLICT',
    });
  });

  it('maps P2002 unique, P2003 foreign key, and P2025 not-found Prisma errors', async () => {
    const createExtension = vi
      .fn()
      .mockRejectedValueOnce({
        code: 'P2002',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23505',
              constraint: 'uq_extension_requests_open_contract',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        code: 'P2003',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23503',
              constraint: 'fk_extension_requests_contract',
            },
          },
        },
      });

    const updateMany = vi.fn().mockRejectedValueOnce({ code: 'P2025' });

    const fakeTx = {
      extension_requests: { create: createExtension },
      contract_events: { create: vi.fn() },
    };

    const repo = new ExtensionsRepository({
      $transaction: vi.fn(
        async (callback: (tx: typeof fakeTx) => Promise<unknown>) =>
          callback(fakeTx),
      ),
      extension_requests: { updateMany },
    } as unknown as PrismaService);

    const input = {
      contractId: 100n,
      requestedEnd,
      actorUserId: 10n,
    };

    await expect(repo.createExtensionRequest(input)).rejects.toMatchObject({
      code: 'OPEN_EXTENSION_EXISTS',
      category: 'CONFLICT',
    });
    await expect(repo.createExtensionRequest(input)).rejects.toMatchObject({
      code: 'CONTRACT_NOT_FOUND',
      category: 'NOT_FOUND',
    });
    await expect(
      repo.updateStatus({
        requestId: 501n,
        expectedStatus: 'pending',
        nextStatus: 'landlord_approved',
      }),
    ).rejects.toMatchObject({
      code: 'EXTENSION_REQUEST_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });
});
