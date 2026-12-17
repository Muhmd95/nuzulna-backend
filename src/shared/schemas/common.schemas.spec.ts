import { z } from 'zod';
import {
  KEYSET_DEFAULT_LIMIT,
  KEYSET_MAX_LIMIT,
  KeysetCursorSchema,
  KeysetLimitSchema,
  KeysetPageResponseSchema,
  KeysetPaginationQuerySchema,
  UuidSchema,
  createKeysetPageResponseSchema,
  createKeysetTimestampField,
  hasCompleteCursorPair,
  keysetCursorPairError,
  toKeysetPage,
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

  describe('KeysetLimitSchema', () => {
    it('defaults to 20 and coerces valid string integers up to 50', () => {
      expect(KeysetLimitSchema.parse(undefined)).toBe(KEYSET_DEFAULT_LIMIT);
      expect(KeysetLimitSchema.parse('50')).toBe(KEYSET_MAX_LIMIT);
      expect(KeysetLimitSchema.parse('1')).toBe(1);
    });

    it('rejects 0, negative, non-integer, and > 50 limits', () => {
      expect(() => KeysetLimitSchema.parse(0)).toThrow();
      expect(() => KeysetLimitSchema.parse(-1)).toThrow();
      expect(() => KeysetLimitSchema.parse(1.5)).toThrow();
      expect(() => KeysetLimitSchema.parse(51)).toThrow();
    });
  });

  describe('KeysetPaginationQuerySchema', () => {
    it('applies default limit when cursor is omitted', () => {
      expect(KeysetPaginationQuerySchema.parse({})).toEqual({
        limit: 20,
      });
    });

    it('accepts paired after_created_at and after_id', () => {
      const parsed = KeysetPaginationQuerySchema.parse({
        after_created_at: '2026-12-01T10:00:00.000Z',
        after_id: '42',
        limit: '15',
      });
      expect(parsed).toEqual({
        after_created_at: '2026-12-01T10:00:00.000Z',
        after_id: '42',
        limit: 15,
      });
    });

    it('rejects half-cursor with error path on after_id', () => {
      const onlyTime = KeysetPaginationQuerySchema.safeParse({
        after_created_at: '2026-12-01T10:00:00.000Z',
      });
      expect(onlyTime.success).toBe(false);
      if (!onlyTime.success) {
        expect(onlyTime.error.issues[0]?.path).toEqual(['after_id']);
        expect(onlyTime.error.issues[0]?.message).toBe(
          'after_created_at and after_id must be provided together.',
        );
      }

      const onlyId = KeysetPaginationQuerySchema.safeParse({
        after_id: '42',
      });
      expect(onlyId.success).toBe(false);
      if (!onlyId.success) {
        expect(onlyId.error.issues[0]?.path).toEqual(['after_id']);
      }
    });

    it('rejects invalid timestamp or non-positive ID', () => {
      expect(() =>
        KeysetPaginationQuerySchema.parse({
          after_created_at: 'not-a-date',
          after_id: '42',
        }),
      ).toThrow();
      expect(() =>
        KeysetPaginationQuerySchema.parse({
          after_created_at: '2026-12-01T10:00:00.000Z',
          after_id: '0',
        }),
      ).toThrow();
    });
  });

  describe('custom cursor helpers & response schemas', () => {
    it('supports custom timestamp fields and response envelopes', () => {
      const customField = createKeysetTimestampField('after_published_at');
      expect(customField.parse('2026-12-01T10:00:00.000Z')).toBe(
        '2026-12-01T10:00:00.000Z',
      );
      expect(hasCompleteCursorPair(undefined, undefined)).toBe(true);
      expect(hasCompleteCursorPair('a', undefined)).toBe(false);
      expect(keysetCursorPairError('after_published_at')).toEqual({
        message: 'after_published_at and after_id must be provided together.',
        path: ['after_id'],
      });

      const itemSchema = z.object({ id: UuidSchema, name: z.string() });
      const responseSchema = KeysetPageResponseSchema(itemSchema);
      const validPayload = {
        items: [{ id: '123e4567-e89b-12d3-a456-426614174000', name: 'Item 1' }],
        next_cursor: {
          after_created_at: '2026-12-01T10:00:00.000Z',
          after_id: '10',
        },
        has_more: true,
      };
      expect(responseSchema.parse(validPayload)).toEqual(validPayload);

      const customResponseSchema = createKeysetPageResponseSchema(
        itemSchema,
        KeysetCursorSchema,
      );
      expect(
        customResponseSchema.parse({
          items: [],
          next_cursor: null,
          has_more: false,
        }),
      ).toEqual({ items: [], next_cursor: null, has_more: false });
    });
  });

  describe('toKeysetPage', () => {
    it('slices limit + 1 rows and extracts cursor when hasMore is true', () => {
      const rows = [
        { id: 3n, created_at: new Date('2026-12-03T00:00:00.000Z') },
        { id: 2n, created_at: new Date('2026-12-02T00:00:00.000Z') },
        { id: 1n, created_at: new Date('2026-12-01T00:00:00.000Z') },
      ];
      const page = toKeysetPage(rows, 2, (last) => ({
        afterCreatedAt: last.created_at,
        afterId: last.id,
      }));
      expect(page).toEqual({
        items: rows.slice(0, 2),
        nextCursor: {
          afterCreatedAt: new Date('2026-12-02T00:00:00.000Z'),
          afterId: 2n,
        },
        hasMore: true,
      });
    });

    it('returns null nextCursor and hasMore false when rows <= limit', () => {
      const rows = [
        { id: 1n, created_at: new Date('2026-12-01T00:00:00.000Z') },
      ];
      const page = toKeysetPage(rows, 2, (last) => ({
        afterCreatedAt: last.created_at,
        afterId: last.id,
      }));
      expect(page).toEqual({
        items: rows,
        nextCursor: null,
        hasMore: false,
      });
    });
  });
});
