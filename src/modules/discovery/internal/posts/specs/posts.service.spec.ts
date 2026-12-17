import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import { Prisma } from '../../../../../generated/prisma/client.js';
import type { IdentityFacade } from '../../../../identity/identity.facade.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { PostsRepository } from '../posts.repository.js';
import { PostsService } from '../posts.service.js';
import type { PostRecord } from '../posts.types.js';

const STANDARD_USER: AuthenticatedUser = {
  userId: '42',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'standard',
  roles: ['standard'],
};

const OTHER_USER: AuthenticatedUser = {
  userId: '99',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'standard',
  roles: ['standard'],
};

const LANDLORD: AuthenticatedUser = {
  userId: '10',
  sessionId: '33333333-3333-4333-8333-333333333333',
  roleType: 'landlord',
  roles: ['landlord'],
};

function postRecord(overrides: Partial<PostRecord> = {}): PostRecord {
  const ts = new Date('2026-12-12T10:00:00.000Z');
  return {
    id: 15n,
    author_user_id: 42n,
    title: 'Room in Dokki',
    city: 'Giza',
    neighborhood: 'Dokki',
    desired_rental_mode: 'rooms',
    budget_min: new Prisma.Decimal('3000.00'),
    budget_max: new Prisma.Decimal('5000.00'),
    desired_start: new Date('2027-01-01T00:00:00.000Z'),
    desired_end: new Date('2027-06-01T00:00:00.000Z'),
    body: 'Quiet engineering student',
    status: 'open',
    expires_at: null,
    created_at: ts,
    updated_at: ts,
    ...overrides,
  };
}

function createSut() {
  const repositoryMock = {
    createPost: vi.fn(),
    findPostById: vi.fn(),
    findPostAccessInfo: vi.fn(),
    findOpenPostsKeyset: vi.fn(),
    findMyPostsKeyset: vi.fn(),
    updatePost: vi.fn(),
    updatePostStatus: vi.fn(),
    deletePost: vi.fn(),
  };
  const identityFacadeMock = {
    getPublicUserSummaries: vi.fn(),
  };
  const log = vi.fn();
  const logger = { log } as unknown as Logger;

  const service = new PostsService(
    repositoryMock as unknown as PostsRepository,
    identityFacadeMock as unknown as IdentityFacade,
    logger,
  );

  return { service, repositoryMock, identityFacadeMock, log };
}

describe('PostsService', () => {
  it('creates a post for standard users and enriches public author summary', async () => {
    const { service, repositoryMock, identityFacadeMock, log } = createSut();

    repositoryMock.createPost.mockResolvedValue(postRecord());
    identityFacadeMock.getPublicUserSummaries.mockResolvedValue(
      new Map([
        [
          '42',
          {
            userId: '42',
            displayName: 'Nour',
            profilePictureUrl: null,
            ratingValue: 4.8,
          },
        ],
      ]),
    );

    const created = await service.createPost(STANDARD_USER, {
      title: 'Room in Dokki',
      city: 'Giza',
      neighborhood: 'Dokki',
      desired_rental_mode: 'rooms',
      budget_min: 3000,
      budget_max: 5000,
      desired_start: '2027-01-01T00:00:00.000Z',
      desired_end: '2027-06-01T00:00:00.000Z',
      body: 'Quiet engineering student',
    });

    expect(created).toMatchObject({
      post_id: '15',
      author_user_id: '42',
      status: 'open',
      author: { user_id: '42', display_name: 'Nour', rating_value: 4.8 },
    });
    expect(log).toHaveBeenCalledWith(
      { postId: '15', authorUserId: '42' },
      'Housing-wanted post created',
    );

    await expect(
      service.createPost(LANDLORD, {
        title: 'Room',
        city: 'Cairo',
        desired_rental_mode: 'rooms',
        budget_max: 4000,
        desired_start: '2027-01-01T00:00:00.000Z',
      }),
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_ROLE',
      category: 'FORBIDDEN',
    });
  });

  it('lists open posts with keyset cursor and hides non-open posts from non-owners', async () => {
    const { service, repositoryMock, identityFacadeMock } = createSut();

    repositoryMock.findOpenPostsKeyset.mockResolvedValue({
      items: [postRecord()],
      nextCursor: {
        afterCreatedAt: new Date('2026-12-12T10:00:00.000Z'),
        afterId: 15n,
      },
    });
    identityFacadeMock.getPublicUserSummaries.mockResolvedValue(new Map());

    const openPage = await service.listOpenPosts({ city: 'Giza', limit: 1 });
    expect(openPage.next_cursor).toEqual({
      after_created_at: '2026-12-12T10:00:00.000Z',
      after_id: '15',
    });
    expect(openPage.has_more).toBe(true);

    repositoryMock.findPostById.mockResolvedValueOnce(
      postRecord({ status: 'open' }),
    );
    await expect(service.getPublicPostById('15')).resolves.toMatchObject({
      post_id: '15',
      status: 'open',
    });

    repositoryMock.findPostById.mockResolvedValue(
      postRecord({ status: 'fulfilled' }),
    );

    await expect(service.getPublicPostById('15')).rejects.toMatchObject({
      code: 'POST_NOT_FOUND',
      category: 'NOT_FOUND',
    });
    await expect(service.getMyPostById(OTHER_USER, '15')).rejects.toMatchObject(
      {
        code: 'POST_ACCESS_DENIED',
        category: 'FORBIDDEN',
      },
    );
    await expect(
      service.getMyPostById(STANDARD_USER, '15'),
    ).resolves.toMatchObject({ post_id: '15', status: 'fulfilled' });
  });

  it('enforces ownership, editable state, partial budget/date cross-checks, and terminal status rules', async () => {
    const { service, repositoryMock, identityFacadeMock } = createSut();
    identityFacadeMock.getPublicUserSummaries.mockResolvedValue(new Map());

    repositoryMock.findPostAccessInfo.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'open',
      budget_min: new Prisma.Decimal('3000.00'),
      budget_max: new Prisma.Decimal('5000.00'),
      desired_start: new Date('2027-01-01T00:00:00.000Z'),
      desired_end: new Date('2027-06-01T00:00:00.000Z'),
    });
    await expect(
      service.updatePost(OTHER_USER, '15', { title: 'Hijack' }),
    ).rejects.toMatchObject({
      code: 'POST_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    repositoryMock.findPostAccessInfo.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'open',
      budget_min: new Prisma.Decimal('3000.00'),
      budget_max: new Prisma.Decimal('5000.00'),
      desired_start: new Date('2027-01-01T00:00:00.000Z'),
      desired_end: new Date('2027-06-01T00:00:00.000Z'),
    });
    await expect(
      service.updatePost(STANDARD_USER, '15', { budget_max: 2000 }),
    ).rejects.toMatchObject({
      code: 'INVALID_BUDGET_RANGE',
      category: 'VALIDATION',
    });

    repositoryMock.findPostAccessInfo.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'expired',
      budget_min: null,
      budget_max: new Prisma.Decimal('5000.00'),
      desired_start: new Date('2027-01-01T00:00:00.000Z'),
      desired_end: null,
    });
    await expect(
      service.updatePost(STANDARD_USER, '15', { title: 'Edit expired' }),
    ).rejects.toMatchObject({
      code: 'POST_NOT_EDITABLE',
      category: 'UNPROCESSABLE',
    });

    repositoryMock.findPostAccessInfo.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'fulfilled',
      budget_min: null,
      budget_max: new Prisma.Decimal('5000.00'),
      desired_start: new Date('2027-01-01T00:00:00.000Z'),
      desired_end: null,
    });
    await expect(
      service.updatePostStatus(STANDARD_USER, '15', { status: 'open' }),
    ).rejects.toMatchObject({
      code: 'POST_FULFILLED_TERMINAL',
      category: 'UNPROCESSABLE',
    });

    repositoryMock.findPostAccessInfo.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'open',
      budget_min: null,
      budget_max: new Prisma.Decimal('5000.00'),
      desired_start: new Date('2027-01-01T00:00:00.000Z'),
      desired_end: null,
    });
    repositoryMock.updatePostStatus.mockResolvedValueOnce(
      postRecord({ status: 'fulfilled' }),
    );
    await expect(
      service.updatePostStatus(STANDARD_USER, '15', { status: 'fulfilled' }),
    ).resolves.toMatchObject({ status: 'fulfilled' });

    repositoryMock.findPostAccessInfo.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'open',
      budget_min: null,
      budget_max: new Prisma.Decimal('5000.00'),
      desired_start: new Date('2027-01-01T00:00:00.000Z'),
      desired_end: null,
    });
    await expect(
      service.getPostAccessInfoForProposals('15'),
    ).resolves.toMatchObject({ id: 15n, status: 'open' });
  });
});
