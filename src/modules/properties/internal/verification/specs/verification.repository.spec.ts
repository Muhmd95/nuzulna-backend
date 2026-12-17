import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { VerificationRepository } from '../verification.repository.js';

describe('VerificationRepository', () => {
  const ts = new Date('2026-12-10T10:00:00.000Z');

  it('uses an external tx client when provided on writes and selects access relations on lookup', async () => {
    const create = vi.fn().mockResolvedValue({ id: 15n });
    const findUnique = vi.fn().mockResolvedValue({ id: 15n });
    const fakeTx = { verification_requests: { create } };
    const prismaMock = {
      verification_requests: { create: vi.fn(), findUnique },
    };

    const repo = new VerificationRepository(
      prismaMock as unknown as PrismaService,
    );

    const created = await repo.createVerificationRequest(
      { apartmentId: 50n, requestedDate: ts, notes: 'Call ahead' },
      fakeTx as never,
    );

    expect(prismaMock.verification_requests.create).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          apartment_id: 50n,
          assignment_id: null,
          status: 'pending',
          requested_date: ts,
          notes: 'Call ahead',
        },
      }),
    );
    expect(created).toEqual({ id: 15n });

    await repo.findVerificationRequestAccessById(15n);
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 15n },
        select: expect.objectContaining({
          apartments: { select: { id: true, landlord_id: true } },
          staff_assignments: {
            select: { assignment_id: true, staff_id: true },
          },
        }),
      }),
    );
  });

  it('maps unique, foreign key, check, and not-found Prisma errors in mapVerificationPersistenceError', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce({
        code: 'P2002',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23505',
              constraint: 'uq_verification_requests_open_apartment',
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
              constraint: 'fk_verification_requests_apartment',
            },
          },
        },
      });

    const queryRaw = vi
      .fn()
      .mockRejectedValueOnce({
        code: 'P2002',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23505',
              constraint: 'uq_verification_requests_assignment',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: 'P0001',
              originalMessage: 'VERIFICATION_REQUEST_NOT_FOUND',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: 'P0001',
              originalMessage: 'INVALID_VERIFICATION_TRANSITION:assigned',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: 'P0001',
              originalMessage: 'STAFF_NOT_FOUND',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: 'P0001',
              originalMessage: 'STAFF_INACTIVE:18',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: 'P0001',
              originalMessage: 'STAFF_TYPE_MISMATCH:verification:office:field',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: 'P0001',
              originalMessage: 'STAFF_SCHEDULE_CONFLICT:18',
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
              constraint: 'pk_apartment_verifications',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: 'P0001',
              originalMessage: 'VERIFICATION_ACCESS_DENIED:owner',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: 'P0001',
              originalMessage: 'VERIFICATION_ACCESS_DENIED:staff',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: 'P0001',
              originalMessage: 'INVALID_VERIFICATION_TRANSITION:verify:pending',
            },
          },
        },
      });

    const repo = new VerificationRepository({
      $queryRaw: queryRaw,
      verification_requests: { create },
    } as unknown as PrismaService);

    await expect(
      repo.createVerificationRequest({ apartmentId: 50n }),
    ).rejects.toMatchObject({
      code: 'VERIFICATION_REQUEST_ALREADY_OPEN',
      category: 'CONFLICT',
    });

    await expect(
      repo.createVerificationRequest({ apartmentId: 999n }),
    ).rejects.toMatchObject({
      code: 'APARTMENT_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    const assignInput = {
      requestId: 10n,
      staffId: 18n,
      actorUserId: 2n,
      assignedByModId: 2n,
      priority: 'high' as const,
    };

    await expect(
      repo.assignVerificationRequest(assignInput),
    ).rejects.toMatchObject({
      code: 'VERIFICATION_ASSIGNMENT_CONFLICT',
      category: 'CONFLICT',
    });

    await expect(
      repo.assignVerificationRequest(assignInput),
    ).rejects.toMatchObject({
      code: 'VERIFICATION_REQUEST_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    await expect(
      repo.assignVerificationRequest(assignInput),
    ).rejects.toMatchObject({
      code: 'INVALID_VERIFICATION_TRANSITION',
      category: 'UNPROCESSABLE',
    });

    await expect(
      repo.assignVerificationRequest(assignInput),
    ).rejects.toMatchObject({
      code: 'STAFF_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    await expect(
      repo.assignVerificationRequest(assignInput),
    ).rejects.toMatchObject({
      code: 'STAFF_INACTIVE',
      category: 'VALIDATION',
      metadata: { staff_id: '18' },
    });

    await expect(
      repo.assignVerificationRequest(assignInput),
    ).rejects.toMatchObject({
      code: 'STAFF_TYPE_MISMATCH',
      category: 'VALIDATION',
      metadata: {
        concern_code: 'verification',
        staff_type: 'office',
        required_staff_type: 'field',
      },
    });

    await expect(
      repo.assignVerificationRequest(assignInput),
    ).rejects.toMatchObject({
      code: 'STAFF_SCHEDULE_CONFLICT',
      category: 'CONFLICT',
      metadata: { staff_id: '18' },
    });

    await expect(
      repo.completeVerificationWithReport({
        requestId: 10n,
        actorUserId: 18n,
        isPrivileged: false,
        verificationDate: ts,
      }),
    ).rejects.toMatchObject({
      code: 'APARTMENT_ALREADY_VERIFIED',
      category: 'CONFLICT',
    });

    await expect(
      repo.cancelVerificationRequest({
        requestId: 10n,
        actorUserId: 99n,
        accessMode: 'owner',
        cancelledAt: ts,
      }),
    ).rejects.toMatchObject({
      code: 'VERIFICATION_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    await expect(
      repo.rejectVerificationRequest({
        requestId: 10n,
        actorUserId: 22n,
        accessMode: 'assigned_staff',
        cancelledAt: ts,
        cancelReason: 'Invalid photos',
      }),
    ).rejects.toMatchObject({
      code: 'VERIFICATION_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    await expect(
      repo.completeVerificationWithReport({
        requestId: 10n,
        actorUserId: 2n,
        isPrivileged: true,
        verificationDate: ts,
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_VERIFICATION_TRANSITION',
      category: 'UNPROCESSABLE',
    });
  });

  it('paginates keyset queries with staff_assignments relation filter and fetches apartment verifications', async () => {
    const findManyRequests = vi
      .fn()
      .mockResolvedValueOnce([
        { id: 20n, created_at: new Date('2026-12-11T10:00:00.000Z') },
        { id: 19n, created_at: ts },
      ])
      .mockResolvedValueOnce([{ id: 18n, created_at: ts }]);
    const findManyVerifications = vi.fn().mockResolvedValue([]);
    const findFirstVerification = vi.fn().mockResolvedValue(null);

    const repo = new VerificationRepository({
      verification_requests: { findMany: findManyRequests },
      apartment_verifications: {
        findMany: findManyVerifications,
        findFirst: findFirstVerification,
      },
    } as unknown as PrismaService);

    const modPage = await repo.findModerationVerificationRequestsKeyset({
      status: 'pending',
      apartmentId: 50n,
      createdFrom: ts,
      createdTo: new Date('2026-12-12T00:00:00.000Z'),
      limit: 1,
      cursor: {
        afterCreatedAt: new Date('2026-12-12T00:00:00.000Z'),
        afterId: 30n,
      },
    });
    expect(modPage.items).toHaveLength(1);
    expect(modPage.nextCursor).toEqual({
      afterCreatedAt: new Date('2026-12-11T10:00:00.000Z'),
      afterId: 20n,
    });
    expect(findManyRequests).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: 2,
      }),
    );

    const staffPage = await repo.findStaffVerificationRequestsKeyset({
      staffId: 18n,
      status: 'assigned',
      limit: 20,
    });
    expect(staffPage.items).toHaveLength(1);
    expect(staffPage.nextCursor).toBeNull();
    expect(findManyRequests).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: {
          staff_assignments: {
            is: {
              staff_id: 18n,
              concern_code: 'verification',
            },
          },
          status: 'assigned',
        },
      }),
    );

    await repo.findApartmentVerifications(50n);
    expect(findManyVerifications).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { verification_requests: { apartment_id: 50n } },
        orderBy: [{ verification_date: 'desc' }, { request_id: 'desc' }],
      }),
    );

    await repo.findLatestApartmentVerification(50n);
    expect(findFirstVerification).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          result: 'passed',
          verification_requests: { apartment_id: 50n },
        },
        orderBy: [{ verification_date: 'desc' }, { request_id: 'desc' }],
      }),
    );
  });
});
