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
      after_user_id: ' 42 ',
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
        after_user_id: '42',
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
        after_user_id: '42',
      }).success,
    ).toBe(false);

    expect(
      MatchPeopleQuerySchema.safeParse({
        after_created_at: '2026-12-01T10:00:00.000Z',
        after_user_id: '0',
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
});
