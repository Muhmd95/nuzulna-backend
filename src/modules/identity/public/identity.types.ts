import type { languages } from '../../../generated/prisma/enums.js';

export type PublicProfileLanguage = languages;
export type PublicPeopleSortBy = 'created_at' | 'rating';
export type PublicPeopleSortDirection = 'asc' | 'desc';

export interface PublicMatchProfile {
  readonly userId: string;
  readonly displayName: string;
  readonly firstName: string | null;
  readonly secondName: string | null;
  readonly about: string | null;
  readonly location: string | null;
  readonly isPublic: boolean;
  readonly profilePictureUrl: string | null;
  readonly openToHousemates: boolean;
  readonly okWithSmoking: boolean | null;
  readonly okWithPets: boolean | null;
  readonly okWithGuests: boolean | null;
  readonly okWithLateHours: boolean | null;
  readonly workplace: string | null;
  readonly ratingValue: number | null;
  readonly profileLanguages: readonly PublicProfileLanguage[];
  readonly preferences: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface FindPublicPeopleInput {
  readonly excludeUserId: string;
  readonly openToHousemates?: boolean | undefined;
  readonly okWithSmoking?: boolean | undefined;
  readonly okWithPets?: boolean | undefined;
  readonly okWithGuests?: boolean | undefined;
  readonly okWithLateHours?: boolean | undefined;
  readonly language?: PublicProfileLanguage | undefined;
  readonly location?: string | undefined;
  readonly workplace?: string | undefined;
  readonly minRating?: number | undefined;
  readonly maxRating?: number | undefined;
  readonly sortBy?: PublicPeopleSortBy | undefined;
  readonly sortDir?: PublicPeopleSortDirection | undefined;
  readonly query?: string | undefined;
  readonly afterCreatedAt?: string | undefined;
  readonly afterUserId?: string | undefined;
  readonly afterRating?: number | null | undefined;
  readonly limit: number;
}

export interface PublicPeopleCursor {
  readonly afterCreatedAt: string;
  readonly afterUserId: string;
  readonly afterRating?: number | null | undefined;
}

export interface PublicPeoplePage {
  readonly items: readonly PublicMatchProfile[];
  readonly nextCursor: PublicPeopleCursor | null;
  readonly hasMore: boolean;
}

export interface PublicUserSummary {
  readonly userId: string;
  readonly displayName: string;
  readonly profilePictureUrl: string | null;
  readonly ratingValue: number | null;
}
