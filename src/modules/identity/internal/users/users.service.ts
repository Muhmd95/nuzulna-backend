import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { CloudinaryService } from '../../../../platform/cloudinary/cloudinary.service.js';
import type { MulterUploadedFile } from '../../../../platform/cloudinary/cloudinary.types.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type { AuthenticatedUser } from '../../public/auth.types.js';
import type {
  FindPublicPeopleInput,
  PublicMatchProfile,
  PublicPeoplePage,
  PublicUserSummary,
} from '../../public/identity.types.js';
import {
  LandlordProfileResponseDto,
  type ListHousematesQueryDto,
  ListHousematesResponseDto,
  type PatchMyHousemateDto,
  type PatchMyProfileDto,
  ProfilePictureResponseDto,
  ProfileResponseDto,
  type PutMyProfileDto,
  ReducedProfileResponseDto,
} from './dto/users.dto.js';
import { UsersRepository } from './users.repository.js';
import type {
  FindPublicPeopleRepoInput,
  LandlordProfileRecord,
  ListHousematesInput,
  MatchProfileRecord,
  ProfilePictureChangeRecord,
  ProfileRecord,
  UpdateProfileInput,
} from './users.types.js';

/** Manages end-user accounts, profiles, spoken languages, and landlord profiles. */
@Injectable()
export class UsersService {
  constructor(
    @Inject(UsersRepository)
    private readonly repository: UsersRepository,
    @Inject(CloudinaryService)
    private readonly cloudinary: CloudinaryService,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async getMyProfile(user: AuthenticatedUser): Promise<ProfileResponseDto> {
    const profile = await this.repository.findProfileByUserId(toUserId(user));
    if (!profile) {
      throw notFoundProfile();
    }
    return toProfileResponse(profile);
  }

  /** First save creates the profile and activates the account through a DB trigger. */
  async putMyProfile(
    user: AuthenticatedUser,
    dto: PutMyProfileDto,
  ): Promise<ProfileResponseDto> {
    const profile = await this.repository.upsertProfile({
      userId: toUserId(user),
      displayName: dto.display_name,
      firstName: dto.first_name ?? null,
      secondName: dto.second_name ?? null,
      about: dto.about ?? null,
      location: dto.location ?? null,
      workplace: dto.workplace ?? null,
      isPublic: dto.is_public ?? true,
      okWithSmoking: dto.ok_with_smoking ?? null,
      okWithPets: dto.ok_with_pets ?? null,
      okWithGuests: dto.ok_with_guests ?? null,
      okWithLateHours: dto.ok_with_late_hours ?? null,
      ...(dto.phone_number !== undefined
        ? { phoneNumber: dto.phone_number }
        : {}),
      languages: dto.profile_languages ?? [],
    });

    this.logger.log({ userId: user.userId }, 'Profile saved');
    return toProfileResponse(profile);
  }

  async patchMyProfile(
    user: AuthenticatedUser,
    dto: PatchMyProfileDto,
  ): Promise<ProfileResponseDto> {
    const input: UpdateProfileInput = {
      userId: toUserId(user),
      ...(dto.display_name !== undefined
        ? { displayName: dto.display_name }
        : {}),
      ...(dto.first_name !== undefined ? { firstName: dto.first_name } : {}),
      ...(dto.second_name !== undefined ? { secondName: dto.second_name } : {}),
      ...(dto.about !== undefined ? { about: dto.about } : {}),
      ...(dto.location !== undefined ? { location: dto.location } : {}),
      ...(dto.workplace !== undefined ? { workplace: dto.workplace } : {}),
      ...(dto.is_public !== undefined ? { isPublic: dto.is_public } : {}),
      ...(dto.ok_with_smoking !== undefined
        ? { okWithSmoking: dto.ok_with_smoking }
        : {}),
      ...(dto.ok_with_pets !== undefined
        ? { okWithPets: dto.ok_with_pets }
        : {}),
      ...(dto.ok_with_guests !== undefined
        ? { okWithGuests: dto.ok_with_guests }
        : {}),
      ...(dto.ok_with_late_hours !== undefined
        ? { okWithLateHours: dto.ok_with_late_hours }
        : {}),
      ...(dto.phone_number !== undefined
        ? { phoneNumber: dto.phone_number }
        : {}),
      ...(dto.profile_languages !== undefined
        ? { languages: dto.profile_languages }
        : {}),
    };

    const profile = await this.repository.updateProfile(input);
    this.logger.log({ userId: user.userId }, 'Profile updated');
    return toProfileResponse(profile);
  }

  async updateMyProfilePicture(
    user: AuthenticatedUser,
    file: MulterUploadedFile | undefined,
  ): Promise<ProfilePictureResponseDto> {
    const uploaded = await this.cloudinary.uploadImage(file, {
      folder: `profiles/${user.userId}`,
      publicIdPrefix: 'avatar',
    });

    let change: ProfilePictureChangeRecord;
    try {
      change = await this.repository.replaceProfilePicture({
        userId: toUserId(user),
        url: uploaded.url,
        publicId: uploaded.public_id,
      });
    } catch (error: unknown) {
      // The upload already happened; remove it if persistence failed.
      await this.deleteCloudinaryAsset(uploaded.public_id, null);
      throw error;
    }

    await this.deleteCloudinaryAsset(
      change.previous_public_id,
      uploaded.public_id,
    );

    this.logger.log(
      { userId: user.userId, publicId: uploaded.public_id },
      'Profile picture updated',
    );

    return ProfilePictureResponseDto.create({
      profile_picture_url: change.profile_picture_url,
      updated_at: change.updated_at.toISOString(),
    } satisfies ProfilePictureResponseDto);
  }

  async deleteMyProfilePicture(user: AuthenticatedUser): Promise<void> {
    const change = await this.repository.clearProfilePicture(toUserId(user));
    await this.deleteCloudinaryAsset(change.previous_public_id, null);
    this.logger.log({ userId: user.userId }, 'Profile picture removed');
  }

  async patchMyHousemate(
    user: AuthenticatedUser,
    dto: PatchMyHousemateDto,
  ): Promise<ProfileResponseDto> {
    const updated = await this.repository.updateHousemateStatus({
      userId: toUserId(user),
      openToHousemates: dto.open_to_housemates,
    });

    this.logger.log(
      { userId: user.userId, openToHousemates: updated.open_to_housemates },
      'Housemate visibility updated',
    );

    return toProfileResponse(updated);
  }

  async getUserProfile(
    caller: AuthenticatedUser,
    targetUserId: string,
  ): Promise<ProfileResponseDto | ReducedProfileResponseDto> {
    const profile = await this.repository.findProfileByUserId(
      BigInt(targetUserId),
    );
    if (!profile) {
      throw notFoundProfile();
    }

    if (profile.is_public || caller.userId === targetUserId) {
      return toProfileResponse(profile);
    }

    return toReducedProfileResponse(profile);
  }

  async listHousemates(
    user: AuthenticatedUser,
    query: ListHousematesQueryDto,
  ): Promise<ListHousematesResponseDto> {
    const input: ListHousematesInput = {
      excludeUserId: toUserId(user),
      limit: query.limit,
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
      ...(query.after_created_at !== undefined
        ? { afterCreatedAt: new Date(query.after_created_at) }
        : {}),
      ...(query.after_user_id !== undefined
        ? { afterUserId: BigInt(query.after_user_id) }
        : {}),
    };

    const page = await this.repository.findHousemates(input);
    const lastItem = page.items[page.items.length - 1];

    return ListHousematesResponseDto.create({
      items: page.items.map(toProfileResponse),
      next_cursor:
        page.hasMore && lastItem
          ? {
              after_created_at: lastItem.created_at.toISOString(),
              after_user_id: lastItem.user_id.toString(),
            }
          : null,
      has_more: page.hasMore,
    } satisfies ListHousematesResponseDto);
  }

  async getMyLandlordProfile(
    user: AuthenticatedUser,
  ): Promise<LandlordProfileResponseDto> {
    const landlord = await this.repository.findLandlordByUserId(toUserId(user));
    if (!landlord) {
      if (!user.roles.includes('landlord')) {
        throw DomainError.forbidden(
          'LANDLORD_ROLE_REQUIRED',
          'Landlord role is required to access this resource.',
        );
      }
      throw DomainError.notFound(
        'LANDLORD_NOT_FOUND',
        'Landlord profile not found.',
      );
    }

    return toLandlordProfileResponse(landlord);
  }

  async getProfileForMatchingForFacade(
    userIdRaw: string,
  ): Promise<PublicMatchProfile | null> {
    const profile = await this.repository.findProfileForMatching(
      parsePositiveBigInt(userIdRaw, 'userId'),
    );
    return profile ? toPublicMatchProfile(profile) : null;
  }

  async findPublicPeopleForFacade(
    input: FindPublicPeopleInput,
  ): Promise<PublicPeoplePage> {
    const repoInput: FindPublicPeopleRepoInput = {
      excludeUserId: parsePositiveBigInt(input.excludeUserId, 'excludeUserId'),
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
      ...(input.query !== undefined ? { query: input.query } : {}),
      ...(input.afterCreatedAt !== undefined
        ? { afterCreatedAt: new Date(input.afterCreatedAt) }
        : {}),
      ...(input.afterUserId !== undefined
        ? {
            afterUserId: parsePositiveBigInt(
              input.afterUserId,
              'after_user_id',
            ),
          }
        : {}),
    };

    const page = await this.repository.findPublicPeopleKeyset(repoInput);
    const lastItem = page.items[page.items.length - 1];

    return {
      items: page.items.map(toPublicMatchProfile),
      nextCursor:
        page.hasMore && lastItem
          ? {
              afterCreatedAt: lastItem.created_at.toISOString(),
              afterUserId: lastItem.user_id.toString(),
            }
          : null,
      hasMore: page.hasMore,
    };
  }

  async getPublicUserSummariesForFacade(
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, PublicUserSummary>> {
    const uniqueIds = Array.from(
      new Set(userIds.map((id) => parsePositiveBigInt(id, 'userId'))),
    );
    if (uniqueIds.length === 0) {
      return new Map();
    }

    const rows = await this.repository.findPublicUserSummaries(uniqueIds);
    const map = new Map<string, PublicUserSummary>();
    for (const row of rows) {
      const id = row.user_id.toString();
      map.set(id, {
        userId: id,
        displayName: row.profiles?.display_name ?? row.user_name,
        profilePictureUrl: row.profiles?.profile_picture_url ?? null,
        ratingValue:
          row.profiles?.rating_value === null ||
          row.profiles?.rating_value === undefined
            ? null
            : Number(row.profiles.rating_value),
      });
    }
    return map;
  }

  private async deleteCloudinaryAsset(
    publicId: string | null,
    skipPublicId: string | null,
  ): Promise<void> {
    if (!publicId || publicId === skipPublicId) {
      return;
    }

    try {
      await this.cloudinary.deleteImage({ publicId, invalidate: true });
    } catch (error: unknown) {
      // The database is already consistent; a remote orphan is preferable to
      // blocking the user with a failed cleanup.
      this.logger.warn(
        { err: error, publicId },
        'Failed to delete Cloudinary profile picture',
      );
    }
  }
}

function toUserId(user: AuthenticatedUser): bigint {
  return BigInt(user.userId);
}

function parsePositiveBigInt(raw: string, fieldName: string): bigint {
  if (!/^[1-9]\d*$/.test(raw)) {
    throw DomainError.validation(
      'INVALID_ID',
      `${fieldName} must be a positive integer string.`,
      { field: fieldName },
    );
  }
  return BigInt(raw);
}

function toPreferencesRecord(
  value: Prisma.JsonValue,
): Readonly<Record<string, unknown>> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Readonly<Record<string, unknown>>;
  }
  return {};
}

function toPublicMatchProfile(record: MatchProfileRecord): PublicMatchProfile {
  return {
    userId: record.user_id.toString(),
    displayName: record.display_name,
    firstName: record.first_name,
    secondName: record.second_name,
    about: record.about,
    location: record.location,
    isPublic: record.is_public,
    profilePictureUrl: record.profile_picture_url,
    openToHousemates: record.open_to_housemates,
    okWithSmoking: record.ok_with_smoking,
    okWithPets: record.ok_with_pets,
    okWithGuests: record.ok_with_guests,
    okWithLateHours: record.ok_with_late_hours,
    workplace: record.workplace,
    ratingValue:
      record.rating_value === null ? null : Number(record.rating_value),
    profileLanguages: record.profile_languages
      .map((item) => item.language)
      .sort(),
    preferences: toPreferencesRecord(record.preferences),
    createdAt: record.created_at.toISOString(),
    updatedAt: record.updated_at.toISOString(),
  };
}

function notFoundProfile(): never {
  throw DomainError.notFound('PROFILE_NOT_FOUND', 'Profile not found.');
}

function toProfileResponse(record: ProfileRecord): ProfileResponseDto {
  return ProfileResponseDto.create({
    user_id: record.user_id.toString(),
    display_name: record.display_name,
    first_name: record.first_name,
    second_name: record.second_name,
    about: record.about,
    location: record.location,
    is_public: record.is_public,
    profile_picture_url: record.profile_picture_url,
    open_to_housemates: record.open_to_housemates,
    ok_with_smoking: record.ok_with_smoking,
    ok_with_pets: record.ok_with_pets,
    ok_with_guests: record.ok_with_guests,
    ok_with_late_hours: record.ok_with_late_hours,
    workplace: record.workplace,
    rating_value:
      record.rating_value === null ? null : Number(record.rating_value),
    profile_languages: record.profile_languages
      .map((item) => item.language)
      .sort(),
    phone_number: record.phone_number,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies ProfileResponseDto);
}

function toReducedProfileResponse(
  record: ProfileRecord,
): ReducedProfileResponseDto {
  return ReducedProfileResponseDto.create({
    user_id: record.user_id.toString(),
    display_name: record.display_name,
    is_public: false,
    profile_picture_url: record.profile_picture_url,
    rating_value:
      record.rating_value === null ? null : Number(record.rating_value),
  } satisfies ReducedProfileResponseDto);
}

function toLandlordProfileResponse(
  record: LandlordProfileRecord,
): LandlordProfileResponseDto {
  return LandlordProfileResponseDto.create({
    landlord_id: record.landlord_id.toString(),
    owner_type: record.owner_type,
    business_name: record.business_name,
    business_phone: record.business_phone,
    registration_no: record.registration_no,
    about: record.about,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies LandlordProfileResponseDto);
}
