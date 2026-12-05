import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { CloudinaryService } from '../../../../platform/cloudinary/cloudinary.service.js';
import type { MulterUploadedFile } from '../../../../platform/cloudinary/cloudinary.types.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type { AuthenticatedUser } from '../../public/auth.types.js';
import {
  type PatchMyProfileDto,
  ProfilePictureResponseDto,
  ProfileResponseDto,
  type PutMyProfileDto,
} from './dto/users.dto.js';
import { UsersRepository } from './users.repository.js';
import type {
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
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies ProfileResponseDto);
}
