import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  CreatePostInput,
  ListMyPostsInput,
  ListOpenPostsInput,
  PostAccessRecord,
  PostKeysetCursorInput,
  PostKeysetPageResult,
  PostRecord,
  UpdatePostInput,
  UpdatePostStatusInput,
} from './posts.types.js';

const POST_SELECT = {
  id: true,
  author_user_id: true,
  title: true,
  city: true,
  neighborhood: true,
  desired_rental_mode: true,
  budget_min: true,
  budget_max: true,
  desired_start: true,
  desired_end: true,
  body: true,
  status: true,
  expires_at: true,
  created_at: true,
  updated_at: true,
} as const satisfies Prisma.housing_wanted_postsSelect;

const POST_ACCESS_SELECT = {
  id: true,
  author_user_id: true,
  status: true,
  budget_min: true,
  budget_max: true,
  desired_start: true,
  desired_end: true,
} as const satisfies Prisma.housing_wanted_postsSelect;

/** Persistence layer for `housing_wanted_posts`. */
@Injectable()
export class PostsRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async createPost(input: CreatePostInput): Promise<PostRecord> {
    try {
      return await this.prisma.housing_wanted_posts.create({
        data: {
          author_user_id: input.authorUserId,
          title: input.title,
          city: input.city,
          ...(input.neighborhood !== undefined
            ? { neighborhood: input.neighborhood }
            : {}),
          desired_rental_mode: input.desiredRentalMode,
          ...(input.budgetMin !== undefined
            ? { budget_min: input.budgetMin }
            : {}),
          budget_max: input.budgetMax,
          desired_start: input.desiredStart,
          ...(input.desiredEnd !== undefined
            ? { desired_end: input.desiredEnd }
            : {}),
          ...(input.body !== undefined ? { body: input.body } : {}),
          ...(input.expiresAt !== undefined
            ? { expires_at: input.expiresAt }
            : {}),
        },
        select: POST_SELECT,
      });
    } catch (error: unknown) {
      mapPostsPersistenceError(error);
    }
  }

  async findPostById(postId: bigint): Promise<PostRecord | null> {
    try {
      return await this.prisma.housing_wanted_posts.findUnique({
        where: { id: postId },
        select: POST_SELECT,
      });
    } catch (error: unknown) {
      mapPostsPersistenceError(error);
    }
  }

  async findPostAccessInfo(postId: bigint): Promise<PostAccessRecord | null> {
    try {
      return await this.prisma.housing_wanted_posts.findUnique({
        where: { id: postId },
        select: POST_ACCESS_SELECT,
      });
    } catch (error: unknown) {
      mapPostsPersistenceError(error);
    }
  }

  async findOpenPostsKeyset(
    input: ListOpenPostsInput,
  ): Promise<PostKeysetPageResult<PostRecord>> {
    try {
      const filters: Prisma.housing_wanted_postsWhereInput[] = [
        { status: 'open' },
      ];

      if (input.city !== undefined) {
        filters.push({
          city: { contains: input.city, mode: 'insensitive' },
        });
      }
      if (input.neighborhood !== undefined) {
        filters.push({
          neighborhood: { contains: input.neighborhood, mode: 'insensitive' },
        });
      }
      if (input.desiredRentalMode !== undefined) {
        filters.push({ desired_rental_mode: input.desiredRentalMode });
      }
      if (input.minBudget !== undefined || input.maxBudget !== undefined) {
        filters.push({
          budget_max: {
            ...(input.minBudget !== undefined ? { gte: input.minBudget } : {}),
            ...(input.maxBudget !== undefined ? { lte: input.maxBudget } : {}),
          },
        });
      }
      if (input.desiredStartFrom !== undefined) {
        filters.push({
          desired_start: { gte: input.desiredStartFrom },
        });
      }
      if (input.query !== undefined) {
        filters.push({
          OR: [
            { title: { contains: input.query, mode: 'insensitive' } },
            { body: { contains: input.query, mode: 'insensitive' } },
            { city: { contains: input.query, mode: 'insensitive' } },
            { neighborhood: { contains: input.query, mode: 'insensitive' } },
          ],
        });
      }
      if (input.cursor) {
        filters.push(buildCreatedAtKeysetWhere(input.cursor));
      }

      const rows = await this.prisma.housing_wanted_posts.findMany({
        where: { AND: filters },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: input.limit + 1,
        select: POST_SELECT,
      });

      return toCreatedAtKeysetPageResult(rows, input.limit);
    } catch (error: unknown) {
      mapPostsPersistenceError(error);
    }
  }

  async findMyPostsKeyset(
    input: ListMyPostsInput,
  ): Promise<PostKeysetPageResult<PostRecord>> {
    try {
      const filters: Prisma.housing_wanted_postsWhereInput[] = [
        { author_user_id: input.authorUserId },
      ];

      if (input.status !== undefined) {
        filters.push({ status: input.status });
      }
      if (input.cursor) {
        filters.push(buildCreatedAtKeysetWhere(input.cursor));
      }

      const rows = await this.prisma.housing_wanted_posts.findMany({
        where: { AND: filters },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: input.limit + 1,
        select: POST_SELECT,
      });

      return toCreatedAtKeysetPageResult(rows, input.limit);
    } catch (error: unknown) {
      mapPostsPersistenceError(error);
    }
  }

  async updatePost(input: UpdatePostInput): Promise<PostRecord> {
    try {
      return await this.prisma.housing_wanted_posts.update({
        where: { id: input.postId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.neighborhood !== undefined
            ? { neighborhood: input.neighborhood }
            : {}),
          ...(input.desiredRentalMode !== undefined
            ? { desired_rental_mode: input.desiredRentalMode }
            : {}),
          ...(input.budgetMin !== undefined
            ? { budget_min: input.budgetMin }
            : {}),
          ...(input.budgetMax !== undefined
            ? { budget_max: input.budgetMax }
            : {}),
          ...(input.desiredStart !== undefined
            ? { desired_start: input.desiredStart }
            : {}),
          ...(input.desiredEnd !== undefined
            ? { desired_end: input.desiredEnd }
            : {}),
          ...(input.body !== undefined ? { body: input.body } : {}),
          ...(input.expiresAt !== undefined
            ? { expires_at: input.expiresAt }
            : {}),
        },
        select: POST_SELECT,
      });
    } catch (error: unknown) {
      mapPostsPersistenceError(error);
    }
  }

  async updatePostStatus(input: UpdatePostStatusInput): Promise<PostRecord> {
    try {
      return await this.prisma.housing_wanted_posts.update({
        where: { id: input.postId },
        data: { status: input.status },
        select: POST_SELECT,
      });
    } catch (error: unknown) {
      mapPostsPersistenceError(error);
    }
  }

  async deletePost(postId: bigint): Promise<void> {
    try {
      await this.prisma.housing_wanted_posts.delete({
        where: { id: postId },
      });
    } catch (error: unknown) {
      mapPostsPersistenceError(error);
    }
  }
}

function buildCreatedAtKeysetWhere(cursor: PostKeysetCursorInput): {
  readonly OR: [
    { readonly created_at: { readonly lt: Date } },
    { readonly created_at: Date; readonly id: { readonly lt: bigint } },
  ];
} {
  return {
    OR: [
      { created_at: { lt: cursor.afterCreatedAt } },
      {
        created_at: cursor.afterCreatedAt,
        id: { lt: cursor.afterId },
      },
    ],
  };
}

function toCreatedAtKeysetPageResult<
  TRecord extends { readonly created_at: Date; readonly id: bigint },
>(rows: readonly TRecord[], limit: number): PostKeysetPageResult<TRecord> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];

  return {
    items,
    nextCursor:
      hasMore && lastItem
        ? { afterCreatedAt: lastItem.created_at, afterId: lastItem.id }
        : null,
  };
}

function mapPostsPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound(
      'POST_NOT_FOUND',
      'Housing-wanted post not found.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    if (dbError.target.includes('fk_housing_wanted_posts_user')) {
      throw DomainError.notFound('USER_NOT_FOUND', 'Author user not found.');
    }
    throw DomainError.notFound(
      'RESOURCE_NOT_FOUND',
      'Referenced record was not found.',
    );
  }

  if (dbError.kind === 'CHECK') {
    if (dbError.target.includes('chk_housing_wanted_posts_budget')) {
      throw DomainError.validation(
        'INVALID_BUDGET_RANGE',
        'Budget violates database range constraints.',
        { field: 'budget_max' },
      );
    }
    if (dbError.target.includes('chk_housing_wanted_posts_dates')) {
      throw DomainError.validation(
        'INVALID_DATE_WINDOW',
        'desired_start must be strictly before desired_end.',
        { field: 'desired_end' },
      );
    }
    throw DomainError.validation(
      'CONSTRAINT_VIOLATION',
      'Input violates database constraints.',
    );
  }

  throw error;
}
