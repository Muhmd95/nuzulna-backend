import { describe, expect, it, vi } from 'vitest';
import { IdentityFacade } from './identity.facade.js';
import type { UsersService } from './internal/users/users.service.js';

describe('IdentityFacade', () => {
  function createSut() {
    const usersServiceMock = {
      getProfileForMatchingForFacade: vi.fn(),
      findPublicPeopleForFacade: vi.fn(),
      getPublicUserSummariesForFacade: vi.fn(),
    };

    const facade = new IdentityFacade(
      usersServiceMock as unknown as UsersService,
    );

    return { facade, usersServiceMock };
  }

  it('delegates matching profile, people search, and author summary queries to UsersService', async () => {
    const { facade, usersServiceMock } = createSut();

    const profile = {
      userId: '42',
      displayName: 'Nour',
      firstName: 'Nour',
      secondName: null,
      about: null,
      location: 'Cairo',
      isPublic: true,
      profilePictureUrl: null,
      openToHousemates: true,
      okWithSmoking: false,
      okWithPets: true,
      okWithGuests: true,
      okWithLateHours: false,
      workplace: 'Cairo University',
      ratingValue: 4.5,
      profileLanguages: ['arabic' as const, 'english' as const],
      preferences: { quiet_study: true },
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    };
    const page = {
      items: [profile],
      nextCursor: null,
      hasMore: false,
    };
    const summaries = new Map([
      [
        '42',
        {
          userId: '42',
          displayName: 'Nour',
          profilePictureUrl: null,
          ratingValue: 4.5,
        },
      ],
    ]);

    usersServiceMock.getProfileForMatchingForFacade.mockResolvedValue(profile);
    usersServiceMock.findPublicPeopleForFacade.mockResolvedValue(page);
    usersServiceMock.getPublicUserSummariesForFacade.mockResolvedValue(
      summaries,
    );

    await expect(facade.getProfileForMatching('42')).resolves.toEqual(profile);
    expect(
      usersServiceMock.getProfileForMatchingForFacade,
    ).toHaveBeenCalledWith('42');

    const query = { excludeUserId: '1', limit: 20, query: 'Cairo' };
    await expect(facade.findPublicPeopleKeyset(query)).resolves.toEqual(page);
    expect(usersServiceMock.findPublicPeopleForFacade).toHaveBeenCalledWith(
      query,
    );

    await expect(facade.getPublicUserSummaries(['42'])).resolves.toEqual(
      summaries,
    );
    expect(
      usersServiceMock.getPublicUserSummariesForFacade,
    ).toHaveBeenCalledWith(['42']);
  });
});
