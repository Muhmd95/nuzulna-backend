import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { PostsRepository } from '../posts.repository.js';

describe('PostsRepository', () => {
  const ts = new Date('2026-12-12T10:00:00.000Z');

  it('creates, updates, transitions status, and deletes housing-wanted posts with explicit select', async () => {
    const create = vi.fn().mockResolvedValue({ id: 15n });
    const update = vi.fn().mockResolvedValue({ id: 15n });
    const del = vi.fn().mockResolvedValue({ id: 15n });
    const repo = new PostsRepository({
      housing_wanted_posts: { create, update, delete: del },
    } as unknown as PrismaService);

    await repo.createPost({
      authorUserId: 42n,
      title: 'Room in Dokki',
      city: 'Giza',
      neighborhood: 'Dokki',
      desiredRentalMode: 'rooms',
      budgetMin: 3000,
      budgetMax: 5000,
      desiredStart: ts,
      body: 'Quiet student',
    });

    expect(create).toHaveBeenCalledWith({
      data: {
        author_user_id: 42n,
        title: 'Room in Dokki',
        city: 'Giza',
        neighborhood: 'Dokki',
        desired_rental_mode: 'rooms',
        budget_min: 3000,
        budget_max: 5000,
        desired_start: ts,
        body: 'Quiet student',
      },
      select: expect.objectContaining({ id: true, body: true, status: true }),
    });

    await repo.updatePost({ postId: 15n, budgetMin: null, body: 'Updated' });
    expect(update).toHaveBeenCalledWith({
      where: { id: 15n },
      data: { budget_min: null, body: 'Updated' },
      select: expect.objectContaining({ id: true }),
    });

    await repo.updatePostStatus({ postId: 15n, status: 'fulfilled' });
    expect(update).toHaveBeenLastCalledWith({
      where: { id: 15n },
      data: { status: 'fulfilled' },
      select: expect.objectContaining({ status: true }),
    });

    await repo.deletePost(15n);
    expect(del).toHaveBeenCalledWith({ where: { id: 15n } });
  });

  it('queries open posts with combined filters and keyset cursor without overwriting OR clauses', async () => {
    const cursorDate = new Date('2026-12-11T10:00:00.000Z');
    const findMany = vi.fn().mockResolvedValue([
      { id: 20n, created_at: new Date('2026-12-10T10:00:00.000Z') },
      { id: 19n, created_at: new Date('2026-12-09T10:00:00.000Z') },
    ]);
    const repo = new PostsRepository({
      housing_wanted_posts: { findMany },
    } as unknown as PrismaService);

    const page = await repo.findOpenPostsKeyset({
      city: 'Cairo',
      desiredRentalMode: 'rooms',
      minBudget: 2000,
      maxBudget: 6000,
      query: 'Dokki',
      cursor: { afterCreatedAt: cursorDate, afterId: 25n },
      limit: 1,
    });

    expect(findMany).toHaveBeenCalledWith({
      where: {
        AND: [
          { status: 'open' },
          { city: { contains: 'Cairo', mode: 'insensitive' } },
          { desired_rental_mode: 'rooms' },
          { budget_max: { gte: 2000, lte: 6000 } },
          {
            OR: [
              { title: { contains: 'Dokki', mode: 'insensitive' } },
              { body: { contains: 'Dokki', mode: 'insensitive' } },
              { city: { contains: 'Dokki', mode: 'insensitive' } },
              { neighborhood: { contains: 'Dokki', mode: 'insensitive' } },
            ],
          },
          {
            OR: [
              { created_at: { lt: cursorDate } },
              { created_at: cursorDate, id: { lt: 25n } },
            ],
          },
        ],
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: 2,
      select: expect.objectContaining({ id: true, title: true }),
    });

    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toEqual({
      afterCreatedAt: new Date('2026-12-10T10:00:00.000Z'),
      afterId: 20n,
    });
  });

  it('maps NOT_FOUND, FOREIGN_KEY, and CHECK constraint errors to DomainErrors', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce({
        code: 'P2003',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23503',
              constraint: 'fk_housing_wanted_posts_user',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        code: 'P2000',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23514',
              constraint: 'chk_housing_wanted_posts_budget',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        code: 'P2000',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23514',
              constraint: 'chk_housing_wanted_posts_dates',
            },
          },
        },
      });
    const update = vi.fn().mockRejectedValueOnce({ code: 'P2025' });

    const repo = new PostsRepository({
      housing_wanted_posts: { create, update },
    } as unknown as PrismaService);

    await expect(
      repo.createPost({
        authorUserId: 999n,
        title: 'Test',
        city: 'Cairo',
        desiredRentalMode: 'whole',
        budgetMax: 5000,
        desiredStart: ts,
      }),
    ).rejects.toMatchObject({
      code: 'USER_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    await expect(
      repo.createPost({
        authorUserId: 42n,
        title: 'Test',
        city: 'Cairo',
        desiredRentalMode: 'whole',
        budgetMin: 6000,
        budgetMax: 5000,
        desiredStart: ts,
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_BUDGET_RANGE',
      category: 'VALIDATION',
    });

    await expect(
      repo.createPost({
        authorUserId: 42n,
        title: 'Test',
        city: 'Cairo',
        desiredRentalMode: 'whole',
        budgetMax: 5000,
        desiredStart: ts,
        desiredEnd: ts,
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_DATE_WINDOW',
      category: 'VALIDATION',
    });

    await expect(
      repo.updatePostStatus({ postId: 999n, status: 'fulfilled' }),
    ).rejects.toMatchObject({
      code: 'POST_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });
});
