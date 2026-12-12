import type {
  housing_post_status,
  Prisma,
  rental_mode,
} from '../../../../generated/prisma/client.js';

export interface PostKeysetCursorInput {
  readonly afterCreatedAt: Date;
  readonly afterId: bigint;
}

export interface PostKeysetPageResult<TRecord> {
  readonly items: readonly TRecord[];
  readonly nextCursor: PostKeysetCursorInput | null;
}

// =========================================================
// Repository Inputs (camelCase)
// =========================================================

export interface CreatePostInput {
  readonly authorUserId: bigint;
  readonly title: string;
  readonly city: string;
  readonly neighborhood?: string | undefined;
  readonly desiredRentalMode: rental_mode;
  readonly budgetMin?: number | undefined;
  readonly budgetMax: number;
  readonly desiredStart: Date;
  readonly desiredEnd?: Date | undefined;
  readonly body?: string | undefined;
  readonly expiresAt?: Date | undefined;
}

export interface UpdatePostInput {
  readonly postId: bigint;
  readonly title?: string | undefined;
  readonly city?: string | undefined;
  readonly neighborhood?: string | null | undefined;
  readonly desiredRentalMode?: rental_mode | undefined;
  readonly budgetMin?: number | null | undefined;
  readonly budgetMax?: number | undefined;
  readonly desiredStart?: Date | undefined;
  readonly desiredEnd?: Date | null | undefined;
  readonly body?: string | null | undefined;
  readonly expiresAt?: Date | null | undefined;
}

export interface UpdatePostStatusInput {
  readonly postId: bigint;
  readonly status: housing_post_status;
}

export interface ListOpenPostsInput {
  readonly city?: string | undefined;
  readonly neighborhood?: string | undefined;
  readonly desiredRentalMode?: rental_mode | undefined;
  readonly minBudget?: number | undefined;
  readonly maxBudget?: number | undefined;
  readonly desiredStartFrom?: Date | undefined;
  readonly query?: string | undefined;
  readonly cursor?: PostKeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListMyPostsInput {
  readonly authorUserId: bigint;
  readonly status?: housing_post_status | undefined;
  readonly cursor?: PostKeysetCursorInput | undefined;
  readonly limit: number;
}

// =========================================================
// Repository Projected Records (snake_case)
// =========================================================

export interface PostRecord {
  readonly id: bigint;
  readonly author_user_id: bigint;
  readonly title: string;
  readonly city: string;
  readonly neighborhood: string | null;
  readonly desired_rental_mode: rental_mode;
  readonly budget_min: Prisma.Decimal | null;
  readonly budget_max: Prisma.Decimal;
  readonly desired_start: Date;
  readonly desired_end: Date | null;
  readonly body: string | null;
  readonly status: housing_post_status;
  readonly expires_at: Date | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface PostAccessRecord {
  readonly id: bigint;
  readonly author_user_id: bigint;
  readonly status: housing_post_status;
  readonly budget_min: Prisma.Decimal | null;
  readonly budget_max: Prisma.Decimal;
  readonly desired_start: Date;
  readonly desired_end: Date | null;
}
