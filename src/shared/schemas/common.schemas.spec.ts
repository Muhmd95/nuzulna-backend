import { z } from 'zod';
import {
  UuidSchema,
  PaginationQuerySchema,
  PaginatedResponseSchema,
} from './common.schemas.js';

describe('common.schemas', () => {
  describe('UuidSchema', () => {
    it('accepts valid UUIDs', () => {
      const valid = '123e4567-e89b-12d3-a456-426614174000';
      expect(UuidSchema.parse(valid)).toBe(valid);
    });

    it('rejects invalid UUIDs', () => {
      expect(() => UuidSchema.parse('not-a-uuid')).toThrow();
    });
  });

  describe('PaginationQuerySchema', () => {
    it('applies defaults when values are missing', () => {
      expect(PaginationQuerySchema.parse({})).toEqual({
        page: 1,
        limit: 20,
      });
    });

    it('coerces string numbers to integers', () => {
      expect(PaginationQuerySchema.parse({ page: '3', limit: '50' })).toEqual({
        page: 3,
        limit: 50,
      });
    });

    it('rejects invalid or negative pages and excessive limits', () => {
      expect(() => PaginationQuerySchema.parse({ page: 0 })).toThrow();
      expect(() => PaginationQuerySchema.parse({ limit: 150 })).toThrow();
    });
  });

  describe('PaginatedResponseSchema', () => {
    it('validates paginated data structure correctly', () => {
      const itemSchema = z.object({
        id: UuidSchema,
        name: z.string(),
      });
      const responseSchema = PaginatedResponseSchema(itemSchema);

      const validPayload = {
        data: [{ id: '123e4567-e89b-12d3-a456-426614174000', name: 'Item 1' }],
        meta: {
          total: 1,
          page: 1,
          limit: 20,
          totalPages: 1,
        },
      };

      expect(responseSchema.parse(validPayload)).toEqual(validPayload);
    });
  });
});
