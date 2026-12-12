import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { DomainError } from '../../../../shared/errors/index.js';
import { IdentityFacade } from '../../../identity/identity.facade.js';
import type {
  AuthenticatedUser,
  AuthUserRole,
} from '../../../identity/public/auth.types.js';
import type { PublicUserSummary } from '../../../identity/public/identity.types.js';
import {
  ListPostsResponseDto,
  PostResponseDto,
  type CreatePostDto,
  type ListMyPostsQueryDto,
  type ListOpenPostsQueryDto,
  type UpdatePostDto,
  type UpdatePostStatusDto,
} from './dto/posts.dto.js';
import { PostsRepository } from './posts.repository.js';
import type {
  PostAccessRecord,
  PostKeysetCursorInput,
  PostRecord,
} from './posts.types.js';

/** Manages customer housing-wanted `POST` records and open-post discovery. */
@Injectable()
export class PostsService {
  constructor(
    @Inject(PostsRepository)
    private readonly repository: PostsRepository,
    @Inject(IdentityFacade)
    private readonly identityFacade: IdentityFacade,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async createPost(
    user: AuthenticatedUser,
    dto: CreatePostDto,
  ): Promise<PostResponseDto> {
    const authorUserId = assertRole(user, ['standard', 'student']);

    const created = await this.repository.createPost({
      authorUserId,
      title: dto.title,
      city: dto.city,
      ...(dto.neighborhood !== undefined
        ? { neighborhood: dto.neighborhood }
        : {}),
      desiredRentalMode: dto.desired_rental_mode,
      ...(dto.budget_min !== undefined ? { budgetMin: dto.budget_min } : {}),
      budgetMax: dto.budget_max,
      desiredStart: new Date(dto.desired_start),
      ...(dto.desired_end !== undefined
        ? { desiredEnd: new Date(dto.desired_end) }
        : {}),
      ...(dto.body !== undefined ? { body: dto.body } : {}),
      ...(dto.expires_at !== undefined
        ? { expiresAt: new Date(dto.expires_at) }
        : {}),
    });

    const authors = await this.identityFacade.getPublicUserSummaries([
      user.userId,
    ]);

    this.logger.log(
      { postId: created.id.toString(), authorUserId: user.userId },
      'Housing-wanted post created',
    );
    return toPostResponseDto(created, authors.get(user.userId) ?? null);
  }

  async listOpenPosts(
    query: ListOpenPostsQueryDto,
  ): Promise<ListPostsResponseDto> {
    const cursor = parseKeysetCursor(query);
    const page = await this.repository.findOpenPostsKeyset({
      ...(query.city !== undefined ? { city: query.city } : {}),
      ...(query.neighborhood !== undefined
        ? { neighborhood: query.neighborhood }
        : {}),
      ...(query.desired_rental_mode !== undefined
        ? { desiredRentalMode: query.desired_rental_mode }
        : {}),
      ...(query.min_budget !== undefined
        ? { minBudget: query.min_budget }
        : {}),
      ...(query.max_budget !== undefined
        ? { maxBudget: query.max_budget }
        : {}),
      ...(query.desired_start_from !== undefined
        ? { desiredStartFrom: new Date(query.desired_start_from) }
        : {}),
      ...(query.q !== undefined ? { query: query.q } : {}),
      cursor,
      limit: query.limit,
    });

    const authors = await this.loadAuthorsMap(page.items);

    return ListPostsResponseDto.create({
      items: page.items.map((item) =>
        toPostResponseDto(
          item,
          authors.get(item.author_user_id.toString()) ?? null,
        ),
      ),
      next_cursor: toNextCursorDto(page.nextCursor),
    } satisfies ListPostsResponseDto);
  }

  async listMyPosts(
    user: AuthenticatedUser,
    query: ListMyPostsQueryDto,
  ): Promise<ListPostsResponseDto> {
    const authorUserId = assertRole(user, ['standard', 'student']);
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findMyPostsKeyset({
      authorUserId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      cursor,
      limit: query.limit,
    });

    const authors = await this.loadAuthorsMap(page.items);

    return ListPostsResponseDto.create({
      items: page.items.map((item) =>
        toPostResponseDto(
          item,
          authors.get(item.author_user_id.toString()) ?? null,
        ),
      ),
      next_cursor: toNextCursorDto(page.nextCursor),
    } satisfies ListPostsResponseDto);
  }

  async getPublicPostById(postIdRaw: string): Promise<PostResponseDto> {
    const postId = parseBigIntId(postIdRaw, 'postId');
    const post = await this.repository.findPostById(postId);

    if (!post || post.status !== 'open') {
      throw DomainError.notFound(
        'POST_NOT_FOUND',
        'Housing-wanted post not found.',
      );
    }

    const authors = await this.loadAuthorsMap([post]);
    return toPostResponseDto(
      post,
      authors.get(post.author_user_id.toString()) ?? null,
    );
  }

  async getMyPostById(
    user: AuthenticatedUser,
    postIdRaw: string,
  ): Promise<PostResponseDto> {
    const callerId = assertRole(user, ['standard', 'student']);
    const postId = parseBigIntId(postIdRaw, 'postId');
    const post = await this.repository.findPostById(postId);

    if (!post) {
      throw DomainError.notFound(
        'POST_NOT_FOUND',
        'Housing-wanted post not found.',
      );
    }

    if (post.author_user_id !== callerId) {
      throw DomainError.forbidden(
        'POST_ACCESS_DENIED',
        'You do not have permission to access this housing-wanted post.',
      );
    }

    const authors = await this.loadAuthorsMap([post]);
    return toPostResponseDto(
      post,
      authors.get(post.author_user_id.toString()) ?? null,
    );
  }

  async updatePost(
    user: AuthenticatedUser,
    postIdRaw: string,
    dto: UpdatePostDto,
  ): Promise<PostResponseDto> {
    const postId = parseBigIntId(postIdRaw, 'postId');
    const { post } = await this.assertPostOwner(postId, user);

    if (post.status !== 'open') {
      throw DomainError.unprocessable(
        'POST_NOT_EDITABLE',
        'Only open housing-wanted posts can be updated.',
      );
    }

    const nextBudgetMin =
      dto.budget_min !== undefined
        ? dto.budget_min
        : post.budget_min === null
          ? null
          : Number(post.budget_min);
    const nextBudgetMax =
      dto.budget_max !== undefined ? dto.budget_max : Number(post.budget_max);
    if (nextBudgetMin !== null && nextBudgetMin > nextBudgetMax) {
      throw DomainError.validation(
        'INVALID_BUDGET_RANGE',
        'budget_min must be less than or equal to budget_max.',
        { field: 'budget_max' },
      );
    }

    const nextStart =
      dto.desired_start !== undefined
        ? new Date(dto.desired_start)
        : post.desired_start;
    const nextEnd =
      dto.desired_end !== undefined
        ? dto.desired_end === null
          ? null
          : new Date(dto.desired_end)
        : post.desired_end;
    if (nextEnd !== null && nextStart >= nextEnd) {
      throw DomainError.validation(
        'INVALID_DATE_WINDOW',
        'desired_start must be strictly before desired_end.',
        { field: 'desired_end' },
      );
    }

    const updated = await this.repository.updatePost({
      postId,
      ...(dto.title !== undefined ? { title: dto.title } : {}),
      ...(dto.city !== undefined ? { city: dto.city } : {}),
      ...(dto.neighborhood !== undefined
        ? { neighborhood: dto.neighborhood }
        : {}),
      ...(dto.desired_rental_mode !== undefined
        ? { desiredRentalMode: dto.desired_rental_mode }
        : {}),
      ...(dto.budget_min !== undefined ? { budgetMin: dto.budget_min } : {}),
      ...(dto.budget_max !== undefined ? { budgetMax: dto.budget_max } : {}),
      ...(dto.desired_start !== undefined
        ? { desiredStart: new Date(dto.desired_start) }
        : {}),
      ...(dto.desired_end !== undefined
        ? {
            desiredEnd:
              dto.desired_end === null ? null : new Date(dto.desired_end),
          }
        : {}),
      ...(dto.body !== undefined ? { body: dto.body } : {}),
      ...(dto.expires_at !== undefined
        ? {
            expiresAt:
              dto.expires_at === null ? null : new Date(dto.expires_at),
          }
        : {}),
    });

    const authors = await this.loadAuthorsMap([updated]);

    this.logger.log(
      { postId: postIdRaw, authorUserId: user.userId },
      'Housing-wanted post updated',
    );
    return toPostResponseDto(
      updated,
      authors.get(updated.author_user_id.toString()) ?? null,
    );
  }

  async updatePostStatus(
    user: AuthenticatedUser,
    postIdRaw: string,
    dto: UpdatePostStatusDto,
  ): Promise<PostResponseDto> {
    const postId = parseBigIntId(postIdRaw, 'postId');
    const { post } = await this.assertPostOwner(postId, user);

    if (post.status === 'fulfilled') {
      throw DomainError.unprocessable(
        'POST_FULFILLED_TERMINAL',
        'Fulfilled posts cannot transition to another status.',
      );
    }

    if (post.status === dto.status) {
      throw DomainError.unprocessable(
        'INVALID_POST_STATUS_TRANSITION',
        `Post is already ${post.status}.`,
      );
    }

    const updated = await this.repository.updatePostStatus({
      postId,
      status: dto.status,
    });

    const authors = await this.loadAuthorsMap([updated]);

    this.logger.log(
      {
        postId: postIdRaw,
        authorUserId: user.userId,
        fromStatus: post.status,
        toStatus: dto.status,
      },
      'Housing-wanted post status updated',
    );
    return toPostResponseDto(
      updated,
      authors.get(updated.author_user_id.toString()) ?? null,
    );
  }

  async deletePost(user: AuthenticatedUser, postIdRaw: string): Promise<void> {
    const postId = parseBigIntId(postIdRaw, 'postId');
    await this.assertPostOwner(postId, user);
    await this.repository.deletePost(postId);

    this.logger.log(
      { postId: postIdRaw, authorUserId: user.userId },
      'Housing-wanted post deleted',
    );
  }

  async getPostAccessInfoForProposals(
    postIdRaw: string,
  ): Promise<PostAccessRecord | null> {
    const postId = parseBigIntId(postIdRaw, 'post_id');
    return this.repository.findPostAccessInfo(postId);
  }

  private async loadAuthorsMap(
    posts: readonly PostRecord[],
  ): Promise<ReadonlyMap<string, PublicUserSummary>> {
    if (posts.length === 0) {
      return new Map();
    }
    const authorIds = posts.map((post) => post.author_user_id.toString());
    return this.identityFacade.getPublicUserSummaries(authorIds);
  }

  private async assertPostOwner(
    postId: bigint,
    user: AuthenticatedUser,
  ): Promise<{ readonly callerId: bigint; readonly post: PostAccessRecord }> {
    const callerId = assertRole(user, ['standard', 'student']);
    const post = await this.repository.findPostAccessInfo(postId);

    if (!post) {
      throw DomainError.notFound(
        'POST_NOT_FOUND',
        'Housing-wanted post not found.',
      );
    }

    if (post.author_user_id !== callerId) {
      throw DomainError.forbidden(
        'POST_ACCESS_DENIED',
        'You do not have permission to modify this housing-wanted post.',
      );
    }

    return { callerId, post };
  }
}

function parsePositiveUserId(userId: string): bigint {
  if (!/^[1-9]\d*$/.test(userId)) {
    throw DomainError.unauthorized(
      'INVALID_OR_EXPIRED_ACCESS_TOKEN',
      'Access token is invalid or has expired.',
    );
  }
  return BigInt(userId);
}

function parseBigIntId(raw: string, fieldName: string): bigint {
  if (!/^[1-9]\d*$/.test(raw)) {
    throw DomainError.validation(
      'INVALID_ID',
      `${fieldName} must be a positive integer string.`,
      { field: fieldName },
    );
  }
  return BigInt(raw);
}

function hasAnyRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): boolean {
  return (
    allowedRoles.includes(user.roleType) ||
    user.roles.some((role) => allowedRoles.includes(role))
  );
}

function assertRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): bigint {
  const callerId = parsePositiveUserId(user.userId);
  if (!hasAnyRole(user, allowedRoles)) {
    throw DomainError.forbidden(
      'INSUFFICIENT_ROLE',
      'You do not have permission to perform this action.',
    );
  }
  return callerId;
}

function parseKeysetCursor(query: {
  readonly after_created_at?: string | undefined;
  readonly after_id?: string | undefined;
}): PostKeysetCursorInput | undefined {
  if (query.after_created_at === undefined || query.after_id === undefined) {
    return undefined;
  }
  return {
    afterCreatedAt: new Date(query.after_created_at),
    afterId: parseBigIntId(query.after_id, 'after_id'),
  };
}

function toNextCursorDto(cursor: PostKeysetCursorInput | null): {
  readonly after_created_at: string;
  readonly after_id: string;
} | null {
  if (!cursor) {
    return null;
  }
  return {
    after_created_at: cursor.afterCreatedAt.toISOString(),
    after_id: cursor.afterId.toString(),
  };
}

function toPostResponseDto(
  record: PostRecord,
  author: PublicUserSummary | null,
): PostResponseDto {
  return PostResponseDto.create({
    post_id: record.id.toString(),
    author_user_id: record.author_user_id.toString(),
    title: record.title,
    city: record.city,
    neighborhood: record.neighborhood,
    desired_rental_mode: record.desired_rental_mode,
    budget_min: record.budget_min === null ? null : Number(record.budget_min),
    budget_max: Number(record.budget_max),
    desired_start: record.desired_start.toISOString(),
    desired_end: record.desired_end ? record.desired_end.toISOString() : null,
    body: record.body,
    status: record.status,
    expires_at: record.expires_at ? record.expires_at.toISOString() : null,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
    author: author
      ? {
          user_id: author.userId,
          display_name: author.displayName,
          profile_picture_url: author.profilePictureUrl,
          rating_value: author.ratingValue,
        }
      : null,
  } satisfies PostResponseDto);
}
