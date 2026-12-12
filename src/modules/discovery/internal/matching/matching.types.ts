import type {
  PublicMatchProfile,
  PublicPeopleCursor,
  PublicProfileLanguage,
} from '../../../identity/public/identity.types.js';

export interface MatchPeopleInput {
  readonly excludeUserId: string;
  readonly openToHousemates?: boolean | undefined;
  readonly okWithSmoking?: boolean | undefined;
  readonly okWithPets?: boolean | undefined;
  readonly okWithGuests?: boolean | undefined;
  readonly okWithLateHours?: boolean | undefined;
  readonly language?: PublicProfileLanguage | undefined;
  readonly location?: string | undefined;
  readonly workplace?: string | undefined;
  readonly query?: string | undefined;
  readonly afterCreatedAt?: string | undefined;
  readonly afterUserId?: string | undefined;
  readonly limit: number;
}

export interface MatchCompatibilitySummary {
  readonly compatibilityScore: number | null;
  readonly matchedPreferences: readonly string[];
}

export interface MatchedPersonCandidate {
  readonly profile: PublicMatchProfile;
  readonly compatibility: MatchCompatibilitySummary;
}

export interface MatchPeopleResult {
  readonly items: readonly MatchedPersonCandidate[];
  readonly nextCursor: PublicPeopleCursor | null;
  readonly hasMore: boolean;
}
