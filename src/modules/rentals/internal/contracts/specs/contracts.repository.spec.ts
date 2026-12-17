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

  it('calls rentals_transition_contract and maps P0001 and Prisma errors', async () => {
    const $queryRaw = vi
      .fn()
      .mockResolvedValueOnce([
        { tenant_user_id: 10n, cancelled_extensions_count: 1 },
      ])
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: 'P0001',
              originalMessage: 'CONTRACT_NOT_ACTIVE:cancelled:completed',
            },
          },
        },
      });

    const createEvent = vi.fn().mockRejectedValueOnce({
      code: 'P2003',
      meta: {
        driverAdapterError: {
          cause: {
            originalCode: '23503',
            constraint: 'fk_contract_events_contract',
          },
        },
      },
    });

    const repo = new ContractsRepository({
      $queryRaw,
      contract_events: { create: createEvent },
    } as unknown as PrismaService);

    await expect(
      repo.transitionContractAtomic({
        contractId: 100n,
        targetStatus: 'cancelled',
        actorUserId: 3n,
        note: 'Tenant requested early move-out',
        extensionCancelReason: 'Contract cancelled.',
      }),
    ).resolves.toEqual({
      tenant_user_id: 10n,
      cancelled_extensions_count: 1,
    });

    await expect(
      repo.transitionContractAtomic({
        contractId: 100n,
        targetStatus: 'cancelled',
        actorUserId: 3n,
        extensionCancelReason: 'Contract cancelled.',
      }),
    ).rejects.toMatchObject({
      code: 'CONTRACT_NOT_ACTIVE',
      category: 'CONFLICT',
    });

    await expect(
      repo.insertContractEvent({
        contractId: 100n,
        eventType: 'extension_refused',
        actorUserId: 3n,
      }),
    ).rejects.toMatchObject({
      code: 'CONTRACT_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });

  it('checks overlapping completed contracts via prisma.contracts.findFirst with exact filters', async () => {
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce({ id: 202n })
      .mockResolvedValueOnce(null);

    const repo = new ContractsRepository({
      contracts: { findFirst },
    } as unknown as PrismaService);

    await expect(
      repo.hasOverlappingCompletedContract({
        excludeContractId: 100n,
        reviewedUserId: 14n,
        apartmentId: 40n,
        plannedStart: start,
        plannedEnd: end,
      }),
    ).resolves.toBe(true);

    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: { not: 100n },
        status: 'completed',
        planned_start: { lt: end },
        planned_end: { gt: start },
        rental_applications: {
          user_id: 14n,
          listings: {
            apartment_id: 40n,
          },
        },
      },
      select: { id: true },
    });

    await expect(
      repo.hasOverlappingCompletedContract({
        excludeContractId: 100n,
        reviewedUserId: 99n,
        apartmentId: 40n,
        plannedStart: start,
        plannedEnd: end,
      }),
    ).resolves.toBe(false);
    expect(findFirst).toHaveBeenCalledTimes(2);
  });
});
