import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import type { PublicMatchProfile } from '../../../identity/public/identity.types.js';
import {
  MatchPeopleResponseDto,
  MatchPersonItemDto,
  type MatchPeopleQueryDto,
} from './dto/matching.dto.js';
import { MatchingRepository } from './matching.repository.js';
import type {
  MatchCompatibilitySummary,
  MatchPeopleInput,
} from './matching.types.js';

const LIVING_PREFERENCE_KEYS = [
  ['ok_with_smoking', 'okWithSmoking'],
  ['ok_with_pets', 'okWithPets'],
  ['ok_with_guests', 'okWithGuests'],
  ['ok_with_late_hours', 'okWithLateHours'],
] as const;

/** User and housemate matching for accommodation discovery. */
@Injectable()
export class MatchingService {
  constructor(
    @Inject(MatchingRepository)
    private readonly repository: MatchingRepository,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async matchPeople(
    user: AuthenticatedUser,
    query: MatchPeopleQueryDto,
  ): Promise<MatchPeopleResponseDto> {
    const input: MatchPeopleInput = {
      excludeUserId: user.userId,
      limit: query.limit,
      ...(query.open_to_housemates !== undefined
        ? { openToHousemates: query.open_to_housemates }
        : {}),
      ...(query.ok_with_smoking !== undefined
        ? { okWithSmoking: query.ok_with_smoking }
        : {}),
      ...(query.ok_with_pets !== undefined
        ? { okWithPets: query.ok_with_pets }
        : {}),
      ...(query.ok_with_guests !== undefined
        ? { okWithGuests: query.ok_with_guests }
        : {}),
      ...(query.ok_with_late_hours !== undefined
        ? { okWithLateHours: query.ok_with_late_hours }
        : {}),
      ...(query.language !== undefined ? { language: query.language } : {}),
      ...(query.location !== undefined ? { location: query.location } : {}),
      ...(query.workplace !== undefined ? { workplace: query.workplace } : {}),
      ...(query.min_rating !== undefined
        ? { minRating: query.min_rating }
        : {}),
      ...(query.max_rating !== undefined
        ? { maxRating: query.max_rating }
        : {}),
      ...(query.sort_by !== undefined ? { sortBy: query.sort_by } : {}),
      ...(query.sort_dir !== undefined ? { sortDir: query.sort_dir } : {}),
      ...(query.q !== undefined ? { query: query.q } : {}),
      ...(query.after_created_at !== undefined
        ? { afterCreatedAt: query.after_created_at }
        : {}),
      ...(query.after_id !== undefined ? { afterUserId: query.after_id } : {}),
      ...(query.after_rating !== undefined
        ? { afterRating: query.after_rating }
        : {}),
    };

    const [callerProfile, page] = await Promise.all([
      this.repository.findCallerProfile(user.userId),
      this.repository.findPublicPeopleKeyset(input),
    ]);

    const items = page.items.map((candidate) =>
      toMatchPersonResponse(
        candidate,
        computeCompatibility(callerProfile, candidate),
      ),
    );

    this.logger.log(
      {
        userId: user.userId,
        returnedCount: items.length,
        hasMore: page.hasMore,
      },
      'Matched public profiles',
    );

    return MatchPeopleResponseDto.create({
      items,
      next_cursor: page.nextCursor
        ? {
            after_created_at: page.nextCursor.afterCreatedAt,
            after_id: page.nextCursor.afterUserId,
            ...(page.nextCursor.afterRating !== undefined
              ? { after_rating: page.nextCursor.afterRating }
              : {}),
          }
        : null,
      has_more: page.hasMore,
    } satisfies MatchPeopleResponseDto);
  }
}

function normalizeText(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

function textsOverlap(a: string | null, b: string | null): boolean {
  const normA = normalizeText(a);
  const normB = normalizeText(b);
  if (normA === null || normB === null) {
    return false;
  }
  return normA === normB || normA.includes(normB) || normB.includes(normA);
}

function isPrimitiveComparable(
  value: unknown,
): value is string | number | boolean {
  return (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  );
}

function computeCompatibility(
  caller: PublicMatchProfile | null,
  candidate: PublicMatchProfile,
): MatchCompatibilitySummary {
  if (!caller) {
    return { compatibilityScore: null, matchedPreferences: [] };
  }

  let comparableCount = 0;
  let matchedCount = 0;
  const matchedPreferences: string[] = [];

  for (const [snakeKey, camelKey] of LIVING_PREFERENCE_KEYS) {
    const callerVal = caller[camelKey];
    const candidateVal = candidate[camelKey];
    if (callerVal !== null && candidateVal !== null) {
      comparableCount += 1;
      if (callerVal === candidateVal) {
        matchedCount += 1;
        matchedPreferences.push(snakeKey);
      }
    }
  }

  if (caller.profileLanguages.length > 0) {
    comparableCount += 1;
    const candidateLanguages = new Set(candidate.profileLanguages);
    if (caller.profileLanguages.some((lang) => candidateLanguages.has(lang))) {
      matchedCount += 1;
      matchedPreferences.push('language');
    }
  }

  if (normalizeText(caller.location) !== null) {
    comparableCount += 1;
    if (textsOverlap(caller.location, candidate.location)) {
      matchedCount += 1;
      matchedPreferences.push('location');
    }
  }

  if (normalizeText(caller.workplace) !== null) {
    comparableCount += 1;
    if (textsOverlap(caller.workplace, candidate.workplace)) {
      matchedCount += 1;
      matchedPreferences.push('workplace');
    }
  }

  for (const key of Object.keys(caller.preferences)) {
    const callerPref = caller.preferences[key];
    const candidatePref = candidate.preferences[key];
    if (
      isPrimitiveComparable(callerPref) &&
      isPrimitiveComparable(candidatePref)
    ) {
      comparableCount += 1;
      if (callerPref === candidatePref) {
        matchedCount += 1;
        matchedPreferences.push(`preferences.${key}`);
      }
    }
  }

  if (comparableCount === 0) {
    return { compatibilityScore: null, matchedPreferences: [] };
  }

  return {
    compatibilityScore: Math.round((matchedCount / comparableCount) * 100),
    matchedPreferences,
  };
}

function toMatchPersonResponse(
  profile: PublicMatchProfile,
  compatibility: MatchCompatibilitySummary,
): MatchPersonItemDto {
  return MatchPersonItemDto.create({
    user_id: profile.userId,
    display_name: profile.displayName,
    first_name: profile.firstName,
    second_name: profile.secondName,
    about: profile.about,
    location: profile.location,
    is_public: profile.isPublic,
    profile_picture_url: profile.profilePictureUrl,
    open_to_housemates: profile.openToHousemates,
    ok_with_smoking: profile.okWithSmoking,
    ok_with_pets: profile.okWithPets,
    ok_with_guests: profile.okWithGuests,
    ok_with_late_hours: profile.okWithLateHours,
    workplace: profile.workplace,
    rating_value: profile.ratingValue,
    profile_languages: [...profile.profileLanguages],
    compatibility_score: compatibility.compatibilityScore,
    matched_preferences: [...compatibility.matchedPreferences],
    created_at: profile.createdAt,
    updated_at: profile.updatedAt,
  } satisfies MatchPersonItemDto);
}
