import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { ContractsRepository } from '../contracts.repository.js';

describe('ContractsRepository', () => {
  const start = new Date('2027-01-01T00:00:00.000Z');
  const end = new Date('2027-06-01T00:00:00.000Z');

  it('calls is_listing_available and get_unavailable_listing_ids via $queryRaw', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ is_available: true }])
      .mockResolvedValueOnce([{ listing_id: '12' }, { listing_id: '15' }]);

    const repo = new ContractsRepository({
      $queryRaw: queryRaw,
    } as unknown as PrismaService);

    await expect(
      repo.isListingAvailable({ listingId: 12n, start, end }),
    ).resolves.toBe(true);
    await expect(
      repo.findUnavailableListingIds([12n, 15n, 20n], start, end),
    ).resolves.toEqual([12n, 15n]);
    await expect(
      repo.findUnavailableListingIds([], start, end),
    ).resolves.toEqual([]);
    expect(queryRaw).toHaveBeenCalledTimes(2);
  });

  it('creates contract with created & approved events inside a transaction and uses explicit select', async () => {
    const contractRow = { id: 100n, status: 'active' };
    const create = vi.fn().mockResolvedValue(contractRow);
    const createMany = vi.fn().mockResolvedValue({ count: 2 });
    const fakeTx = {
      contracts: { create },
      contract_events: { createMany },
    };

    const repo = new ContractsRepository({
      $transaction: vi.fn(
        async (callback: (tx: typeof fakeTx) => Promise<unknown>) =>
          callback(fakeTx),
      ),
    } as unknown as PrismaService);

    const created = await repo.createContractWithEvents({
      rentalApplicationId: 77n,
      plannedStart: start,
      plannedEnd: end,
      depositAmount: 10000,
      agreedRent: 10000,
      contractTerms: 'Standard lease agreement',
      actorUserId: 9n,
      note: 'Approved after verification',
    });

    expect(created).toEqual(contractRow);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          status: 'active',
          rental_application_id: 77n,
          planned_start: start,
          planned_end: end,
          deposit_amount: 10000,
          agreed_rent: 10000,
          contract_terms: 'Standard lease agreement',
        },
        select: expect.objectContaining({
          id: true,
          contract_terms: true,
        }),
      }),
    );
    expect(createMany).toHaveBeenCalledWith({
      data: [
        {
          contract_id: 100n,
          event_type: 'created',
          actor_user_id: 9n,
          note: null,
        },
        {
          contract_id: 100n,
          event_type: 'approved',
          actor_user_id: 9n,
          note: 'Approved after verification',
        },
      ],
    });
  });

  it('paginates contracts and contract events with keyset take + 1', async () => {
    const t1 = new Date('2027-01-03T00:00:00.000Z');
    const t2 = new Date('2027-01-02T00:00:00.000Z');
    const t3 = new Date('2027-01-01T00:00:00.000Z');

    const findContracts = vi.fn().mockResolvedValue([
      { id: 30n, created_at: t1 },
      { id: 29n, created_at: t2 },
      { id: 28n, created_at: t3 },
    ]);
    const findEvents = vi
      .fn()
      .mockResolvedValue([{ event_id: 5n, event_time: t1 }]);

    const repo = new ContractsRepository({
      contracts: { findMany: findContracts },
      contract_events: { findMany: findEvents },
    } as unknown as PrismaService);

    const page = await repo.findMyContractsKeyset({
      callerUserId: 10n,
      limit: 2,
    });
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toEqual({ afterCreatedAt: t2, afterId: 29n });

    const eventsPage = await repo.findContractEventsKeyset({
      contractId: 100n,
      limit: 2,
    });
    expect(eventsPage.items).toHaveLength(1);
    expect(eventsPage.nextCursor).toBeNull();
  });

  it('transitions active contract, refuses open extensions, returns assignment IDs, and logs events', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const extFindMany = vi.fn().mockResolvedValue([
      { request_id: 501n, assignment_id: 88n },
      { request_id: 502n, assignment_id: null },
    ]);
    const extUpdateMany = vi.fn().mockResolvedValue({ count: 2 });
    const evtCreateMany = vi.fn().mockResolvedValue({ count: 2 });
    const evtCreate = vi.fn().mockResolvedValue({ event_id: 900n });
    const findUniqueOrThrow = vi
      .fn()
      .mockResolvedValue({ id: 100n, status: 'cancelled' });

    const fakeTx = {
      contracts: { updateMany, findUniqueOrThrow },
      extension_requests: { findMany: extFindMany, updateMany: extUpdateMany },
      contract_events: { createMany: evtCreateMany, create: evtCreate },
    };

    const repo = new ContractsRepository({
      $transaction: vi.fn(
        async (callback: (tx: typeof fakeTx) => Promise<unknown>) =>
          callback(fakeTx),
      ),
    } as unknown as PrismaService);

    const result = await repo.transitionToCancelled({
      contractId: 100n,
      actorUserId: 3n,
      note: 'Tenant requested early move-out',
    });

    expect(result.cancelledExtensionAssignmentIds).toEqual([88n]);
    expect(extUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { request_id: { in: [501n, 502n] } },
        data: expect.objectContaining({ status: 'refused' }),
      }),
    );
    expect(evtCreate).toHaveBeenCalledWith({
      data: {
        contract_id: 100n,
        event_type: 'cancelled',
        actor_user_id: 3n,
        note: 'Tenant requested early move-out',
      },
    });
  });

  it('maps 23P01 exclusion, P2002 unique, P2003 foreign key, 23514 check, and P2025 not-found errors', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23P01',
              constraint: 'trg_contracts_enforce_availability',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        code: 'P2002',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23505',
              constraint: 'uq_contracts_rental_application',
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
              constraint: 'fk_contracts_rental_application',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23514',
              constraint: 'chk_contracts_window',
            },
          },
        },
      });

    const update = vi.fn().mockRejectedValueOnce({ code: 'P2025' });

    const fakeTx = {
      contracts: { create },
      contract_events: { createMany: vi.fn() },
    };

    const repo = new ContractsRepository({
      $transaction: vi.fn(
        async (callback: (tx: typeof fakeTx) => Promise<unknown>) =>
          callback(fakeTx),
      ),
      contracts: { update },
    } as unknown as PrismaService);

    const input = {
      rentalApplicationId: 77n,
      plannedStart: start,
      plannedEnd: end,
      depositAmount: 10000,
      agreedRent: 10000,
      contractTerms: 'Standard terms',
      actorUserId: 9n,
    };

    await expect(repo.createContractWithEvents(input)).rejects.toMatchObject({
      code: 'LISTING_UNAVAILABLE',
      category: 'CONFLICT',
    });
    await expect(repo.createContractWithEvents(input)).rejects.toMatchObject({
      code: 'CONTRACT_ALREADY_EXISTS',
      category: 'CONFLICT',
    });
    await expect(repo.createContractWithEvents(input)).rejects.toMatchObject({
      code: 'APPLICATION_NOT_FOUND',
      category: 'NOT_FOUND',
    });
    await expect(repo.createContractWithEvents(input)).rejects.toMatchObject({
      code: 'INVALID_CONTRACT_WINDOW',
      category: 'VALIDATION',
    });
    await expect(
      repo.updateContractPlannedEnd({ contractId: 100n, plannedEnd: end }),
    ).rejects.toMatchObject({
      code: 'CONTRACT_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });
});
