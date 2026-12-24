import { describe, expect, it, vi } from 'vitest';
import type { IdentityFacade } from '../../../../identity/identity.facade.js';
import { MatchingRepository } from '../matching.repository.js';

describe('MatchingRepository', () => {
  function createSut() {
    const identityFacadeMock = {
      getProfileForMatching: vi.fn(),
      findPublicPeopleKeyset: vi.fn(),
    };

    const repository = new MatchingRepository(
      identityFacadeMock as unknown as IdentityFacade,
    );

    return { repository, identityFacadeMock };
  }

  it('delegates caller profile lookup to IdentityFacade.getProfileForMatching', async () => {
    const { repository, identityFacadeMock } = createSut();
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
      profileLanguages: ['arabic' as const],
      preferences: {},
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    };
    identityFacadeMock.getProfileForMatching.mockResolvedValue(profile);

    await expect(repository.findCallerProfile('42')).resolves.toEqual(profile);
    expect(identityFacadeMock.getProfileForMatching).toHaveBeenCalledWith('42');
  });

  it('delegates people search and omits undefined optional filters', async () => {
    const { repository, identityFacadeMock } = createSut();
    const page = { items: [], nextCursor: null, hasMore: false };
    identityFacadeMock.findPublicPeopleKeyset.mockResolvedValue(page);

    await expect(
      repository.findPublicPeopleKeyset({
        excludeUserId: '42',
        openToHousemates: true,
        okWithPets: false,
        language: 'arabic',
        query: 'Cairo',
        limit: 20,
      }),
    ).resolves.toEqual(page);

    expect(identityFacadeMock.findPublicPeopleKeyset).toHaveBeenCalledWith({
      excludeUserId: '42',
      openToHousemates: true,
      okWithPets: false,
      language: 'arabic',
      query: 'Cairo',
      limit: 20,
    });
  });

  it('forwards rating filters, sort params, and null afterRating cursors', async () => {
    const { repository, identityFacadeMock } = createSut();
    identityFacadeMock.findPublicPeopleKeyset.mockResolvedValue({
      items: [],
      nextCursor: null,
      hasMore: false,
    });

    await repository.findPublicPeopleKeyset({
      excludeUserId: '42',
      minRating: 0,
      maxRating: 5,
      sortBy: 'rating',
      sortDir: 'desc',
      afterRating: null,
      afterCreatedAt: '2026-12-01T10:00:00.000Z',
      afterUserId: '10',
      limit: 5,
    });

    expect(identityFacadeMock.findPublicPeopleKeyset).toHaveBeenCalledWith({
      excludeUserId: '42',
      minRating: 0,
      maxRating: 5,
      sortBy: 'rating',
      sortDir: 'desc',
      afterRating: null,
      afterCreatedAt: '2026-12-01T10:00:00.000Z',
      afterUserId: '10',
      limit: 5,
    });
  });
});
