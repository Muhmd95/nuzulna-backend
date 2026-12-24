import { Inject, Injectable } from '@nestjs/common';
import { IdentityFacade } from '../../../identity/identity.facade.js';
import type {
  PublicMatchProfile,
  PublicPeoplePage,
} from '../../../identity/public/identity.types.js';
import type { MatchPeopleInput } from './matching.types.js';

/** Read gateway for matching; delegates profile queries to `IdentityFacade` to respect module boundaries. */
@Injectable()
export class MatchingRepository {
  constructor(
    @Inject(IdentityFacade)
    private readonly identityFacade: IdentityFacade,
  ) {}

  async findCallerProfile(userId: string): Promise<PublicMatchProfile | null> {
    return this.identityFacade.getProfileForMatching(userId);
  }

  async findPublicPeopleKeyset(
    input: MatchPeopleInput,
  ): Promise<PublicPeoplePage> {
    return this.identityFacade.findPublicPeopleKeyset({
      excludeUserId: input.excludeUserId,
      limit: input.limit,
      ...(input.openToHousemates !== undefined
        ? { openToHousemates: input.openToHousemates }
        : {}),
      ...(input.okWithSmoking !== undefined
        ? { okWithSmoking: input.okWithSmoking }
        : {}),
      ...(input.okWithPets !== undefined
        ? { okWithPets: input.okWithPets }
        : {}),
      ...(input.okWithGuests !== undefined
        ? { okWithGuests: input.okWithGuests }
        : {}),
      ...(input.okWithLateHours !== undefined
        ? { okWithLateHours: input.okWithLateHours }
        : {}),
      ...(input.language !== undefined ? { language: input.language } : {}),
      ...(input.location !== undefined ? { location: input.location } : {}),
      ...(input.workplace !== undefined ? { workplace: input.workplace } : {}),
      ...(input.minRating !== undefined ? { minRating: input.minRating } : {}),
      ...(input.maxRating !== undefined ? { maxRating: input.maxRating } : {}),
      ...(input.sortBy !== undefined ? { sortBy: input.sortBy } : {}),
      ...(input.sortDir !== undefined ? { sortDir: input.sortDir } : {}),
      ...(input.query !== undefined ? { query: input.query } : {}),
      ...(input.afterCreatedAt !== undefined
        ? { afterCreatedAt: input.afterCreatedAt }
        : {}),
      ...(input.afterUserId !== undefined
        ? { afterUserId: input.afterUserId }
        : {}),
      ...(input.afterRating !== undefined
        ? { afterRating: input.afterRating }
        : {}),
    });
  }
}
