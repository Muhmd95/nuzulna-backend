import { describe, expect, it } from 'vitest';
import {
  MatchPeopleQuerySchema,
  MatchPeopleResponseSchema,
} from './matching.dto.js';

describe('Matching DTO schemas', () => {
  it('applies defaults and coerces boolean and numeric query filters', () => {
    expect(MatchPeopleQuerySchema.safeParse({})).toMatchObject({
      success: true,
      data: { limit: 20 },
    });

    const parsed = MatchPeopleQuerySchema.safeParse({
      open_to_housemates: 'true',
      ok_with_smoking: 'false',
      ok_with_pets: 'true',
      ok_with_guests: 'true',
      ok_with_late_hours: 'false',
      language: 'arabic',
      location: ' Maadi ',
      workplace: ' Cairo University ',
      q: ' quiet ',
      after_created_at: '2026-12-01T10:00:00.000Z',
      after_id: ' 42 ',
      limit: '15',
    });

    expect(parsed).toMatchObject({
      success: true,
      data: {
        open_to_housemates: true,
        ok_with_smoking: false,
        ok_with_pets: true,
        ok_with_guests: true,
        ok_with_late_hours: false,
        language: 'arabic',
        location: 'Maadi',
        workplace: 'Cairo University',
        q: 'quiet',
        after_created_at: '2026-12-01T10:00:00.000Z',
        after_id: '42',
        limit: 15,
      },
    });
  });

  it('rejects partial keyset cursors, invalid IDs, and out-of-range limits', () => {
    expect(
      MatchPeopleQuerySchema.safeParse({
        after_created_at: '2026-12-01T10:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      MatchPeopleQuerySchema.safeParse({
        after_id: '42',
      }).success,
    ).toBe(false);

    expect(
      MatchPeopleQuerySchema.safeParse({
        after_created_at: '2026-12-01T10:00:00.000Z',
        after_id: '0',
      }).success,
    ).toBe(false);

    expect(MatchPeopleQuerySchema.safeParse({ limit: '0' }).success).toBe(
      false,
    );
    expect(MatchPeopleQuerySchema.safeParse({ limit: '51' }).success).toBe(
      false,
    );
    expect(MatchPeopleQuerySchema.safeParse({ q: '   ' }).success).toBe(false);
    expect(
      MatchPeopleQuerySchema.safeParse({ ok_with_pets: 'yes' }).success,
    ).toBe(false);
  });

  it('validates MatchPeopleResponseSchema structure without private PII fields', () => {
    const valid = MatchPeopleResponseSchema.safeParse({
      items: [
        {
          user_id: '88',
          display_name: 'Nour',
          first_name: 'Nour',
          second_name: null,
          about: 'Computer science student',
          location: 'Cairo',
          is_public: true,
          profile_picture_url: null,
          open_to_housemates: true,
          ok_with_smoking: false,
          ok_with_pets: true,
          ok_with_guests: true,
          ok_with_late_hours: false,
          workplace: 'Cairo University',
          rating_value: 4.5,
          profile_languages: ['arabic', 'english'],
          compatibility_score: 85,
          matched_preferences: ['ok_with_smoking', 'ok_with_pets', 'language'],
          created_at: '2026-12-01T10:00:00.000Z',
          updated_at: '2026-12-02T10:00:00.000Z',
        },
      ],
      next_cursor: null,
      has_more: false,
    });

    expect(valid.success).toBe(true);
  });

  it('accepts valid rating filters, sort options, and numeric or null after_rating cursors', () => {
    const parsedZero = MatchPeopleQuerySchema.parse({
      min_rating: '0',
      max_rating: '5',
      sort_by: 'rating',
      sort_dir: 'asc',
      after_rating: '0',
      after_created_at: '2026-12-01T10:00:00.000Z',
      after_id: '10',
    });
    expect(parsedZero).toMatchObject({
      min_rating: 0,
      max_rating: 5,
      sort_by: 'rating',
      sort_dir: 'asc',
      after_rating: 0,
      after_created_at: '2026-12-01T10:00:00.000Z',
      after_id: '10',
    });

    const parsedDecimal = MatchPeopleQuerySchema.parse({
      min_rating: '4.5',
      sort_by: 'rating',
      sort_dir: 'desc',
      after_rating: '4.5',
      after_created_at: '2026-12-01T10:00:00.000Z',
      after_id: '12',
    });
    expect(parsedDecimal.after_rating).toBe(4.5);

    const parsedNull = MatchPeopleQuerySchema.parse({
      sort_by: 'rating',
      after_rating: 'null',
      after_created_at: '2026-12-01T10:00:00.000Z',
      after_id: '13',
    });
    expect(parsedNull.after_rating).toBeNull();
  });

  it('rejects invalid rating bounds, malformed after_rating, and invalid cursor pairing', () => {
    expect(
      MatchPeopleQuerySchema.safeParse({ min_rating: '4.5', max_rating: '3' })
        .success,
    ).toBe(false);
    expect(
      MatchPeopleQuerySchema.safeParse({ min_rating: '-0.1' }).success,
    ).toBe(false);
    expect(
      MatchPeopleQuerySchema.safeParse({ max_rating: '5.1' }).success,
    ).toBe(false);
    expect(
      MatchPeopleQuerySchema.safeParse({
        sort_by: 'rating',
        after_rating: '',
        after_created_at: '2026-12-01T10:00:00.000Z',
        after_id: '10',
      }).success,
    ).toBe(false);
    expect(
      MatchPeopleQuerySchema.safeParse({
        sort_by: 'rating',
        after_rating: '6',
        after_created_at: '2026-12-01T10:00:00.000Z',
        after_id: '10',
      }).success,
    ).toBe(false);
    expect(
      MatchPeopleQuerySchema.safeParse({
        sort_by: 'rating',
        after_created_at: '2026-12-01T10:00:00.000Z',
        after_id: '10',
      }).success,
    ).toBe(false);
    expect(
      MatchPeopleQuerySchema.safeParse({
        sort_by: 'rating',
        after_rating: '4.2',
      }).success,
    ).toBe(false);
    expect(
      MatchPeopleQuerySchema.safeParse({
        after_rating: '4.2',
        after_created_at: '2026-12-01T10:00:00.000Z',
        after_id: '10',
      }).success,
    ).toBe(false);
    expect(
      MatchPeopleQuerySchema.safeParse({
        sort_by: 'created_at',
        after_rating: '4.2',
        after_created_at: '2026-12-01T10:00:00.000Z',
        after_id: '10',
      }).success,
    ).toBe(false);
  });
});
