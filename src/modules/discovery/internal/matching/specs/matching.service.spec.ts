import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { PublicMatchProfile } from '../../../../identity/public/identity.types.js';
import type { MatchingRepository } from '../matching.repository.js';
import { MatchingService } from '../matching.service.js';

const CALLER: AuthenticatedUser = {
  userId: '42',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'standard',
  roles: ['standard'],
};

function publicProfile(
  overrides: Partial<PublicMatchProfile> = {},
): PublicMatchProfile {
  return {
    userId: '88',
    displayName: 'Salma',
    firstName: 'Salma',
    secondName: null,
    about: 'Quiet grad student',
    location: 'Maadi, Cairo',
    isPublic: true,
    profilePictureUrl: null,
    openToHousemates: true,
    okWithSmoking: false,
    okWithPets: true,
    okWithGuests: true,
    okWithLateHours: false,
    workplace: 'Cairo University',
    ratingValue: 4.8,
    profileLanguages: ['arabic', 'english'],
    preferences: { schedule: 'early_bird' },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
    ...overrides,
  };
}

function createSut() {
  const repositoryMock = {
    findCallerProfile: vi.fn(),
    findPublicPeopleKeyset: vi.fn(),
  };
  const log = vi.fn();
  const logger = { log } as unknown as Logger;

  const service = new MatchingService(
    repositoryMock as unknown as MatchingRepository,
    logger,
  );

  return { service, repositoryMock, log };
}

describe('MatchingService', () => {
  it('computes compatibility score across living preferences, language, location, workplace, and JSONB preferences', async () => {
    const { service, repositoryMock, log } = createSut();

    repositoryMock.findCallerProfile.mockResolvedValue(
      publicProfile({
        userId: '42',
        displayName: 'Nour',
        okWithSmoking: false,
        okWithPets: true,
        okWithGuests: false,
        okWithLateHours: null,
        location: 'Cairo',
        workplace: 'Cairo University',
        profileLanguages: ['arabic'],
        preferences: { schedule: 'early_bird' },
      }),
    );

    repositoryMock.findPublicPeopleKeyset.mockResolvedValue({
      items: [
        publicProfile({
          userId: '88',
          okWithSmoking: false,
          okWithPets: true,
          okWithGuests: true,
          okWithLateHours: false,
          location: 'Maadi, Cairo',
          workplace: 'Cairo University',
          profileLanguages: ['arabic', 'english'],
          preferences: { schedule: 'early_bird' },
        }),
      ],
      nextCursor: {
        afterCreatedAt: '2026-12-01T10:00:00.000Z',
        afterUserId: '88',
      },
      hasMore: true,
    });

    const result = await service.matchPeople(CALLER, {
      open_to_housemates: true,
      ok_with_smoking: false,
      q: 'Cairo',
      limit: 1,
    });

    expect(repositoryMock.findPublicPeopleKeyset).toHaveBeenCalledWith({
      excludeUserId: '42',
      openToHousemates: true,
      okWithSmoking: false,
      query: 'Cairo',
      limit: 1,
    });

    // Comparable: smoking(match), pets(match), guests(miss), language(match), location(match), workplace(match), preferences.schedule(match) => 6/7 = 86%
    expect(result).toEqual({
      items: [
        expect.objectContaining({
          user_id: '88',
          display_name: 'Salma',
          compatibility_score: 86,
          matched_preferences: [
            'ok_with_smoking',
            'ok_with_pets',
            'language',
            'location',
            'workplace',
            'preferences.schedule',
          ],
        }),
      ],
      next_cursor: {
        after_created_at: '2026-12-01T10:00:00.000Z',
        after_user_id: '88',
      },
      has_more: true,
    });
    expect(log).toHaveBeenCalledWith(
      { userId: '42', returnedCount: 1, hasMore: true },
      'Matched public profiles',
    );
  });

  it('returns null compatibility_score when caller has no profile or no comparable attributes', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.findCallerProfile.mockResolvedValueOnce(null);
    repositoryMock.findPublicPeopleKeyset.mockResolvedValueOnce({
      items: [publicProfile()],
      nextCursor: null,
      hasMore: false,
    });

    const withoutProfile = await service.matchPeople(CALLER, { limit: 20 });
    expect(withoutProfile.items[0]?.compatibility_score).toBeNull();
    expect(withoutProfile.items[0]?.matched_preferences).toEqual([]);

    repositoryMock.findCallerProfile.mockResolvedValueOnce(
      publicProfile({
        userId: '42',
        okWithSmoking: null,
        okWithPets: null,
        okWithGuests: null,
        okWithLateHours: null,
        location: null,
        workplace: null,
        profileLanguages: [],
        preferences: {},
      }),
    );
    repositoryMock.findPublicPeopleKeyset.mockResolvedValueOnce({
      items: [publicProfile()],
      nextCursor: null,
      hasMore: false,
    });

    const emptyPrefs = await service.matchPeople(CALLER, { limit: 20 });
    expect(emptyPrefs.items[0]?.compatibility_score).toBeNull();
    expect(emptyPrefs.items[0]?.matched_preferences).toEqual([]);
  });

  it('rejects malformed caller userId', async () => {
    const { service } = createSut();

    await expect(
      service.matchPeople({ ...CALLER, userId: 'abc' }, { limit: 20 }),
    ).rejects.toMatchObject({
      code: 'INVALID_OR_EXPIRED_ACCESS_TOKEN',
      category: 'UNAUTHORIZED',
    });
  });
});
