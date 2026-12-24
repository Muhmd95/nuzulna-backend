import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import type { languages } from '../../../../generated/prisma/enums.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  ClearProfilePictureRecord,
  FindPublicPeopleRepoInput,
  LandlordProfileRecord,
  MatchProfileRecord,
  ProfilePictureChangeRecord,
  ProfileRecord,
  PublicPeoplePageRecord,
  PublicUserSummaryRecord,
  ReplaceProfilePictureInput,
  UpdateHousemateStatusInput,
  UpdateProfileInput,
  UpsertProfileInput,
} from './users.types.js';

const MATCH_PROFILE_SELECT = {
  user_id: true,
  display_name: true,
  first_name: true,
  second_name: true,
  about: true,
  location: true,
  is_public: true,
  profile_picture_url: true,
  open_to_housemates: true,
  ok_with_smoking: true,
  ok_with_pets: true,
  ok_with_guests: true,
  ok_with_late_hours: true,
  workplace: true,
  rating_value: true,
  preferences: true,
  created_at: true,
  updated_at: true,
  profile_languages: {
    select: { language: true },
    orderBy: { language: 'asc' },
  },
} as const satisfies Prisma.profilesSelect;

const PUBLIC_USER_SUMMARY_SELECT = {
  user_id: true,
  user_name: true,
  profiles: {
    select: {
      display_name: true,
      profile_picture_url: true,
      rating_value: true,
    },
  },
} as const satisfies Prisma.usersSelect;

const PROFILE_SELECT = {
  user_id: true,
  display_name: true,
  first_name: true,
  second_name: true,
  about: true,
  location: true,
  is_public: true,
  profile_picture_url: true,
  open_to_housemates: true,
  ok_with_smoking: true,
  ok_with_pets: true,
  ok_with_guests: true,
  ok_with_late_hours: true,
  workplace: true,
  rating_value: true,
  created_at: true,
  updated_at: true,
  profile_languages: {
    select: { language: true },
    orderBy: { language: 'asc' },
  },
  phone_number: true,
} satisfies Prisma.profilesSelect;

/** Persistence layer for users, profiles, profile_languages, and landlords tables. */
@Injectable()
export class UsersRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async findProfileByUserId(userId: bigint): Promise<ProfileRecord | null> {
    try {
      return await this.prisma.profiles.findUnique({
        where: { user_id: userId },
        select: PROFILE_SELECT,
      });
    } catch (error: unknown) {
      mapUsersPersistenceError(error);
    }
  }

  /** Creates the profile on first save, or replaces the core fields on later saves. */
  async upsertProfile(input: UpsertProfileInput): Promise<ProfileRecord> {
    try {
      return await this.prisma.profiles.upsert({
        where: { user_id: input.userId },
        create: {
          user_id: input.userId,
          display_name: input.displayName,
          first_name: input.firstName,
          second_name: input.secondName,
          about: input.about,
          location: input.location,
          workplace: input.workplace,
          is_public: input.isPublic,
          ok_with_smoking: input.okWithSmoking,
          ok_with_pets: input.okWithPets,
          ok_with_guests: input.okWithGuests,
          ok_with_late_hours: input.okWithLateHours,
          ...(input.phoneNumber !== undefined
            ? { phone_number: input.phoneNumber }
            : {}),
          ...(input.languages.length > 0
            ? {
                profile_languages: {
                  create: toLanguageCreates(input.languages),
                },
              }
            : {}),
        },
        update: {
          display_name: input.displayName,
          first_name: input.firstName,
          second_name: input.secondName,
          about: input.about,
          location: input.location,
          workplace: input.workplace,
          is_public: input.isPublic,
          ok_with_smoking: input.okWithSmoking,
          ok_with_pets: input.okWithPets,
          ok_with_guests: input.okWithGuests,
          ok_with_late_hours: input.okWithLateHours,
          ...(input.phoneNumber !== undefined
            ? { phone_number: input.phoneNumber }
            : {}),
          profile_languages: {
            deleteMany: {},
            ...(input.languages.length > 0
              ? { create: toLanguageCreates(input.languages) }
              : {}),
          },
        },
        select: PROFILE_SELECT,
      });
    } catch (error: unknown) {
      mapUsersPersistenceError(error);
    }
  }

  /** Updates only the provided core fields and, when supplied, replaces languages. */
  async updateProfile(input: UpdateProfileInput): Promise<ProfileRecord> {
    try {
      const data: Prisma.profilesUpdateInput = {};
      if (input.displayName !== undefined) {
        data.display_name = input.displayName;
      }
      if (input.firstName !== undefined) {
        data.first_name = input.firstName;
      }
      if (input.secondName !== undefined) {
        data.second_name = input.secondName;
      }
      if (input.about !== undefined) {
        data.about = input.about;
      }
      if (input.location !== undefined) {
        data.location = input.location;
      }
      if (input.workplace !== undefined) {
        data.workplace = input.workplace;
      }
      if (input.isPublic !== undefined) {
        data.is_public = input.isPublic;
      }
      if (input.okWithSmoking !== undefined) {
        data.ok_with_smoking = input.okWithSmoking;
      }
      if (input.okWithPets !== undefined) {
        data.ok_with_pets = input.okWithPets;
      }
      if (input.okWithGuests !== undefined) {
        data.ok_with_guests = input.okWithGuests;
      }
      if (input.okWithLateHours !== undefined) {
        data.ok_with_late_hours = input.okWithLateHours;
      }
      if (input.phoneNumber !== undefined) {
        data.phone_number = input.phoneNumber;
      }
      if (input.languages !== undefined) {
        data.profile_languages = {
          deleteMany: {},
          ...(input.languages.length > 0
            ? { create: toLanguageCreates(input.languages) }
            : {}),
        };
      }

      return await this.prisma.profiles.update({
        where: { user_id: input.userId },
        data,
        select: PROFILE_SELECT,
      });
    } catch (error: unknown) {
      mapUsersPersistenceError(error);
    }
  }

  /** Replaces the stored picture and returns the asset that must be deleted remotely. */
  async replaceProfilePicture(
    input: ReplaceProfilePictureInput,
  ): Promise<ProfilePictureChangeRecord> {
    try {
      const current = await this.prisma.profiles.findUnique({
        where: { user_id: input.userId },
        select: {
          profile_picture_url: true,
          profile_picture_public_id: true,
        },
      });
      if (!current) {
        throw DomainError.notFound('PROFILE_NOT_FOUND', 'Profile not found.');
      }

      const updated = await this.prisma.profiles.update({
        where: { user_id: input.userId },
        data: {
          profile_picture_url: input.url,
          profile_picture_public_id: input.publicId,
        },
        select: {
          profile_picture_url: true,
          profile_picture_public_id: true,
          updated_at: true,
        },
      });

      return {
        previous_public_id: current.profile_picture_public_id,
        previous_url: current.profile_picture_url,
        ...updated,
      };
    } catch (error: unknown) {
      mapUsersPersistenceError(error);
    }
  }

  /** Clears the stored picture and returns the asset that must be deleted remotely. */
  async clearProfilePicture(
    userId: bigint,
  ): Promise<ClearProfilePictureRecord> {
    try {
      const current = await this.prisma.profiles.findUnique({
        where: { user_id: userId },
        select: {
          profile_picture_url: true,
          profile_picture_public_id: true,
        },
      });
      if (!current) {
        throw DomainError.notFound('PROFILE_NOT_FOUND', 'Profile not found.');
      }

      if (
        current.profile_picture_url === null &&
        current.profile_picture_public_id === null
      ) {
        return { previous_public_id: null, previous_url: null };
      }

      await this.prisma.profiles.update({
        where: { user_id: userId },
        data: {
          profile_picture_url: null,
          profile_picture_public_id: null,
        },
      });

      return {
        previous_public_id: current.profile_picture_public_id,
        previous_url: current.profile_picture_url,
      };
    } catch (error: unknown) {
      mapUsersPersistenceError(error);
    }
  }

  /** Explicitly sets `open_to_housemates` (never toggles). */
  async updateHousemateStatus(
    input: UpdateHousemateStatusInput,
  ): Promise<ProfileRecord> {
    try {
      return await this.prisma.profiles.update({
        where: { user_id: input.userId },
        data: { open_to_housemates: input.openToHousemates },
        select: PROFILE_SELECT,
      });
    } catch (error: unknown) {
      mapUsersPersistenceError(error);
    }
  }

  async findLandlordByUserId(
    userId: bigint,
  ): Promise<LandlordProfileRecord | null> {
    try {
      return await this.prisma.landlords.findUnique({
        where: { landlord_id: userId },
        select: {
          landlord_id: true,
          owner_type: true,
          business_name: true,
          business_phone: true,
          registration_no: true,
          about: true,
          created_at: true,
          updated_at: true,
        },
      });
    } catch (error: unknown) {
      mapUsersPersistenceError(error);
    }
  }

  async findProfileForMatching(
    userId: bigint,
  ): Promise<MatchProfileRecord | null> {
    try {
      return await this.prisma.profiles.findUnique({
        where: { user_id: userId },
        select: MATCH_PROFILE_SELECT,
      });
    } catch (error: unknown) {
      mapUsersPersistenceError(error);
    }
  }

  async findPublicPeopleKeyset(
    input: FindPublicPeopleRepoInput,
  ): Promise<PublicPeoplePageRecord> {
    try {
      const filters: Prisma.profilesWhereInput[] = [
        { is_public: true },
        { user_id: { not: input.excludeUserId } },
        { users: { account_status: 'active' } },
      ];

      if (input.openToHousemates !== undefined) {
        filters.push({ open_to_housemates: input.openToHousemates });
      }
      if (input.okWithSmoking !== undefined) {
        filters.push({ ok_with_smoking: input.okWithSmoking });
      }
      if (input.okWithPets !== undefined) {
        filters.push({ ok_with_pets: input.okWithPets });
      }
      if (input.okWithGuests !== undefined) {
        filters.push({ ok_with_guests: input.okWithGuests });
      }
      if (input.okWithLateHours !== undefined) {
        filters.push({ ok_with_late_hours: input.okWithLateHours });
      }
      if (input.language !== undefined) {
        filters.push({
          profile_languages: { some: { language: input.language } },
        });
      }
      if (input.location !== undefined) {
        filters.push({
          location: { contains: input.location, mode: 'insensitive' },
        });
      }
      if (input.workplace !== undefined) {
        filters.push({
          workplace: { contains: input.workplace, mode: 'insensitive' },
        });
      }
      if (input.minRating !== undefined || input.maxRating !== undefined) {
        filters.push({
          rating_value: {
            ...(input.minRating !== undefined ? { gte: input.minRating } : {}),
            ...(input.maxRating !== undefined ? { lte: input.maxRating } : {}),
          },
        });
      }
      if (input.query !== undefined) {
        filters.push({
          OR: [
            { display_name: { contains: input.query, mode: 'insensitive' } },
            { location: { contains: input.query, mode: 'insensitive' } },
            { workplace: { contains: input.query, mode: 'insensitive' } },
            { about: { contains: input.query, mode: 'insensitive' } },
          ],
        });
      }

      const sortBy = input.sortBy ?? 'created_at';
      const sortDir = input.sortDir ?? 'desc';

      if (
        input.afterCreatedAt !== undefined &&
        input.afterUserId !== undefined
      ) {
        if (sortBy === 'rating') {
          if (input.afterRating === undefined) {
            throw DomainError.validation(
              'INVALID_CURSOR',
              'after_rating is required when paginating with sort_by=rating.',
              { field: 'after_rating' },
            );
          }
          if (input.afterRating === null) {
            filters.push({
              AND: [
                { rating_value: null },
                {
                  OR: [
                    { created_at: { lt: input.afterCreatedAt } },
                    {
                      created_at: input.afterCreatedAt,
                      user_id: { lt: input.afterUserId },
                    },
                  ],
                },
              ],
            });
          } else {
            const ratingComparison =
              sortDir === 'asc'
                ? { gt: input.afterRating }
                : { lt: input.afterRating };
            filters.push({
              OR: [
                { rating_value: null },
                { rating_value: ratingComparison },
                {
                  rating_value: input.afterRating,
                  created_at: { lt: input.afterCreatedAt },
                },
                {
                  rating_value: input.afterRating,
                  created_at: input.afterCreatedAt,
                  user_id: { lt: input.afterUserId },
                },
              ],
            });
          }
        } else if (sortDir === 'asc') {
          filters.push({
            OR: [
              { created_at: { gt: input.afterCreatedAt } },
              {
                created_at: input.afterCreatedAt,
                user_id: { gt: input.afterUserId },
              },
            ],
          });
        } else {
          filters.push({
            OR: [
              { created_at: { lt: input.afterCreatedAt } },
              {
                created_at: input.afterCreatedAt,
                user_id: { lt: input.afterUserId },
              },
            ],
          });
        }
      }

      const orderBy: Prisma.profilesOrderByWithRelationInput[] =
        sortBy === 'rating'
          ? [
              { rating_value: { sort: sortDir, nulls: 'last' } },
              { created_at: 'desc' },
              { user_id: 'desc' },
            ]
          : [{ created_at: sortDir }, { user_id: sortDir }];

      const rows = await this.prisma.profiles.findMany({
        where: { AND: filters },
        orderBy,
        take: input.limit + 1,
        select: MATCH_PROFILE_SELECT,
      });

      const hasMore = rows.length > input.limit;
      return {
        items: hasMore ? rows.slice(0, input.limit) : rows,
        hasMore,
      };
    } catch (error: unknown) {
      mapUsersPersistenceError(error);
    }
  }

  async findPublicUserSummaries(
    userIds: readonly bigint[],
  ): Promise<readonly PublicUserSummaryRecord[]> {
    if (userIds.length === 0) {
      return [];
    }

    try {
      return await this.prisma.users.findMany({
        where: {
          user_id: { in: [...userIds] },
          account_status: 'active',
        },
        select: PUBLIC_USER_SUMMARY_SELECT,
      });
    } catch (error: unknown) {
      mapUsersPersistenceError(error);
    }
  }
}

function toLanguageCreates(languages: readonly languages[]) {
  return languages.map((language) => ({ language }));
}

function mapUsersPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound('PROFILE_NOT_FOUND', 'Profile not found.');
  }

  if (dbError.kind === 'UNIQUE') {
    if (dbError.target.includes('phone_number')) {
      throw DomainError.conflict(
        'PHONE_NUMBER_ALREADY_EXISTS',
        'Phone number is already registered.',
        { field: 'phone_number' },
      );
    }
    throw DomainError.conflict(
      'PROFILE_CONFLICT',
      'Profile data conflicts with an existing record.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    throw DomainError.notFound('USER_NOT_FOUND', 'User not found.');
  }

  if (dbError.kind === 'CHECK') {
    throw DomainError.validation(
      'PROFILE_CONSTRAINT_VIOLATION',
      'Profile data violates a database constraint.',
    );
  }

  throw error;
}
