import { z } from 'zod';

/** Reusable UUID schema for validating entity IDs. */
export const UuidSchema = z.string().uuid();

export const KEYSET_DEFAULT_LIMIT = 20;
export const KEYSET_MAX_LIMIT = 50;

/** Reusable schema for positive numeric BigInt ID strings. */
export const PositiveNumericIdSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, 'ID must be a positive integer string.');

/** Coerced integer limit for keyset-paginated endpoints (1-50, default 20). */
export const KeysetLimitSchema = z.coerce
  .number()
  .int('Limit must be an integer.')
  .min(1, 'Limit must be at least 1.')
  .max(KEYSET_MAX_LIMIT, 'Limit must be at most 50.')
  .default(KEYSET_DEFAULT_LIMIT)
  .describe('Maximum number of items per page (1-50)');

/** Creates an optional ISO-8601 UTC timestamp cursor query field. */
export function createKeysetTimestampField(fieldName: string) {
  return z
    .string()
    .trim()
    .datetime(`${fieldName} must be a valid ISO-8601 UTC timestamp.`)
    .optional()
    .describe(
      `Cursor ${fieldName.replace(/^after_/, '')} timestamp from the previous page last item`,
    );
}

/** Optional cursor ID tie-breaker query field. */
export const KeysetAfterIdField = PositiveNumericIdSchema.optional().describe(
  'Cursor ID tie-breaker from the previous page last item',
);

/** Standard created_at + id keyset pagination query fields. */
export const KeysetPaginationFields = {
  after_created_at: createKeysetTimestampField('after_created_at'),
  after_id: KeysetAfterIdField,
  limit: KeysetLimitSchema,
} as const;

/** Checks that a cursor timestamp and ID are either both present or both omitted. */
export function hasCompleteCursorPair(
  timestamp: string | undefined,
  id: string | undefined,
): boolean {
  return (timestamp === undefined) === (id === undefined);
}

/** Checks that `after_created_at` and `after_id` are provided together. */
export function hasCompleteKeysetCursor(query: {
  readonly after_created_at?: string | undefined;
  readonly after_id?: string | undefined;
}): boolean {
  return hasCompleteCursorPair(query.after_created_at, query.after_id);
}

/** Standard Zod `.refine(...)` error config for paired keyset cursor fields. */
export function keysetCursorPairError(timestampField = 'after_created_at'): {
  readonly message: string;
  readonly path: [string];
} {
  return {
    message: `${timestampField} and after_id must be provided together.`,
    path: ['after_id'],
  };
}

export const KEYSET_CURSOR_PAIR_ERROR =
  keysetCursorPairError('after_created_at');

/** Standalone keyset pagination query schema for endpoints without extra filters. */
export const KeysetPaginationQuerySchema = z
  .object(KeysetPaginationFields)
  .refine(hasCompleteKeysetCursor, keysetCursorPairError('after_created_at'));

/** Standard `next_cursor` object schema for `created_at` + `id` keyset responses. */
export const KeysetCursorSchema = z.object({
  after_created_at: z
    .string()
    .datetime()
    .describe('Cursor created_at timestamp for fetching the next page'),
  after_id: z
    .string()
    .describe('Cursor ID tie-breaker for fetching the next page'),
});

/** Factory for keyset-paginated API response schemas with a custom cursor schema. */
export function createKeysetPageResponseSchema<
  TItem extends z.ZodTypeAny,
  TCursor extends z.ZodTypeAny,
>(itemSchema: TItem, cursorSchema: TCursor) {
  return z.object({
    items: z.array(itemSchema),
    next_cursor: cursorSchema
      .nullable()
      .describe('Cursor for the next page, or null when no more items exist'),
    has_more: z.boolean().describe('Whether another page is available'),
  });
}

/** Factory for standard `created_at` + `after_id` keyset-paginated response schemas. */
export function KeysetPageResponseSchema<TItem extends z.ZodTypeAny>(
  itemSchema: TItem,
) {
  return createKeysetPageResponseSchema(itemSchema, KeysetCursorSchema);
}

/** Repository keyset page result. */
export interface KeysetPage<TItem, TCursor> {
  readonly items: readonly TItem[];
  readonly nextCursor: TCursor | null;
  readonly hasMore: boolean;
}

/** Slices a `limit + 1` query result into `{ items, nextCursor, hasMore }`. */
export function toKeysetPage<TItem, TCursor>(
  rows: readonly TItem[],
  limit: number,
  extractCursor: (lastItem: TItem) => TCursor | null,
): KeysetPage<TItem, TCursor> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];
  return {
    items,
    nextCursor:
      hasMore && lastItem !== undefined ? extractCursor(lastItem) : null,
    hasMore,
  };
}
