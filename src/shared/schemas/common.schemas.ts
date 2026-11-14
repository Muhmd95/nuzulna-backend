import { z } from 'zod';

/** Reusable UUID schema for validating entity IDs */
export const UuidSchema = z.string().uuid();

/** Reusable query parameters for paginated endpoints */
export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

/**
 * Generic factory for paginated API response schemas.
 *
 * @param itemSchema - The Zod schema for individual data items.
 */
export function PaginatedResponseSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z.object({
    data: z.array(itemSchema),
    meta: z.object({
      total: z.number().int().nonnegative(),
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      totalPages: z.number().int().nonnegative(),
    }),
  });
}
