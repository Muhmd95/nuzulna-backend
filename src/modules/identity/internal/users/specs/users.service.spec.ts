import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import type { CloudinaryService } from '../../../../../platform/cloudinary/cloudinary.service.js';
import type { MulterUploadedFile } from '../../../../../platform/cloudinary/cloudinary.types.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { AuthenticatedUser } from '../../../public/auth.types.js';
import type {
  PatchMyProfileDto,
  PatchProfilePreferencesDto,
  PutMyProfileDto,
} from '../dto/users.dto.js';
import type { UsersRepository } from '../users.repository.js';
import { UsersService } from '../users.service.js';
import type { ProfileRecord } from '../users.types.js';

const USER: AuthenticatedUser = {
  userId: '42',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'standard',
  roles: ['standard'],
};

const FILE: MulterUploadedFile = {
  fieldname: 'file',
  originalname: 'avatar.jpg',
  encoding: '7bit',
  mimetype: 'image/jpeg',
  size: 3,
  buffer: Buffer.from('abc'),
};

function profileRecord(overrides: Partial<ProfileRecord> = {}): ProfileRecord {
  return {
    user_id: 42n,
    display_name: 'Nour',
    first_name: null,
    second_name: null,
    about: null,
    location: null,
    is_public: true,
    profile_picture_url: null,
    open_to_housemates: false,
    workplace: null,
    preferences: {},
    rating_value: null,
    created_at: new Date('2026-12-01T10:00:00.000Z'),
    updated_at: new Date('2026-12-02T10:00:00.000Z'),
    profile_languages: [],
    ...overrides,
  };
}

function createSut() {
  const repositoryMock = {
    findProfileByUserId: vi.fn(),
    upsertProfile: vi.fn(),
    updateProfile: vi.fn(),
    replaceProfilePicture: vi.fn(),
    clearProfilePicture: vi.fn(),
    mergeProfilePreferences: vi.fn(),
  };
  const cloudinaryMock = {
    uploadImage: vi.fn(),
    deleteImage: vi.fn(),
  };
  const log = vi.fn();
  const warn = vi.fn();
  const logger = { log, warn } as unknown as Logger;

  const service = new UsersService(
    repositoryMock as unknown as UsersRepository,
    cloudinaryMock as unknown as CloudinaryService,
    logger,
  );

  return { service, repositoryMock, cloudinaryMock, log, warn };
}

describe('UsersService', () => {
  it('returns the authenticated user profile with languages and rating', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findProfileByUserId.mockResolvedValue(
      profileRecord({
        first_name: 'Nour',
        profile_picture_url: 'https://cdn.example/avatar.webp',
        profile_languages: [{ language: 'arabic' }, { language: 'english' }],
        preferences: { budget: 5000 },
      }),
    );

    const result = await service.getMyProfile(USER);

    expect(repositoryMock.findProfileByUserId).toHaveBeenCalledWith(42n);
    expect(result).toMatchObject({
      user_id: '42',
      display_name: 'Nour',
      first_name: 'Nour',
      profile_languages: ['arabic', 'english'],
      preferences: { budget: 5000 },
      created_at: '2026-12-01T10:00:00.000Z',
      updated_at: '2026-12-02T10:00:00.000Z',
    });
  });

  it('throws PROFILE_NOT_FOUND when the profile does not exist', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findProfileByUserId.mockResolvedValue(null);

    await expect(service.getMyProfile(USER)).rejects.toMatchObject({
      code: 'PROFILE_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });

  it('creates the profile with defaults on PUT', async () => {
    const { service, repositoryMock, log } = createSut();
    repositoryMock.upsertProfile.mockResolvedValue(profileRecord());

    const dto = {
      display_name: 'Nour',
    } as PutMyProfileDto;

    await service.putMyProfile(USER, dto);

    expect(repositoryMock.upsertProfile).toHaveBeenCalledWith({
      userId: 42n,
      displayName: 'Nour',
      firstName: null,
      secondName: null,
      about: null,
      location: null,
      workplace: null,
      isPublic: true,
      languages: [],
    });
    expect(log).toHaveBeenCalledWith({ userId: '42' }, 'Profile saved');
  });

  it('passes only provided fields on PATCH', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.updateProfile.mockResolvedValue(profileRecord());

    const dto = {
      display_name: 'Nour',
      location: null,
      profile_languages: ['english'],
    } as PatchMyProfileDto;

    await service.patchMyProfile(USER, dto);

    expect(repositoryMock.updateProfile).toHaveBeenCalledWith({
      userId: 42n,
      displayName: 'Nour',
      location: null,
      languages: ['english'],
    });
  });

  it('replaces the profile picture and deletes the previous asset', async () => {
    const { service, repositoryMock, cloudinaryMock } = createSut();
    cloudinaryMock.uploadImage.mockResolvedValue({
      public_id: 'profiles/42/avatar_new',
      url: 'https://cdn.example/avatar_new.webp',
      width: 100,
      height: 100,
      format: 'webp',
      bytes: 10,
    });
    repositoryMock.replaceProfilePicture.mockResolvedValue({
      previous_public_id: 'profiles/42/avatar_old',
      previous_url: 'https://cdn.example/avatar_old.webp',
      profile_picture_url: 'https://cdn.example/avatar_new.webp',
      profile_picture_public_id: 'profiles/42/avatar_new',
      updated_at: new Date('2026-12-02T10:00:00.000Z'),
    });
    cloudinaryMock.deleteImage.mockResolvedValue({
      public_id: 'profiles/42/avatar_old',
      deleted: true,
      result: 'ok',
    });

    const result = await service.updateMyProfilePicture(USER, FILE);

    expect(cloudinaryMock.uploadImage).toHaveBeenCalledWith(FILE, {
      folder: 'profiles/42',
      publicIdPrefix: 'avatar',
    });
    expect(repositoryMock.replaceProfilePicture).toHaveBeenCalledWith({
      userId: 42n,
      url: 'https://cdn.example/avatar_new.webp',
      publicId: 'profiles/42/avatar_new',
    });
    expect(cloudinaryMock.deleteImage).toHaveBeenCalledWith({
      publicId: 'profiles/42/avatar_old',
      invalidate: true,
    });
    expect(result).toMatchObject({
      profile_picture_url: 'https://cdn.example/avatar_new.webp',
      updated_at: '2026-12-02T10:00:00.000Z',
    });
  });

  it('deletes the newly uploaded asset when persistence fails', async () => {
    const { service, repositoryMock, cloudinaryMock } = createSut();
    cloudinaryMock.uploadImage.mockResolvedValue({
      public_id: 'profiles/42/avatar_new',
      url: 'https://cdn.example/avatar_new.webp',
      width: 100,
      height: 100,
      format: 'webp',
      bytes: 10,
    });
    repositoryMock.replaceProfilePicture.mockRejectedValue(
      DomainError.notFound('PROFILE_NOT_FOUND', 'Profile not found.'),
    );
    cloudinaryMock.deleteImage.mockResolvedValue({
      public_id: 'profiles/42/avatar_new',
      deleted: true,
      result: 'ok',
    });

    await expect(
      service.updateMyProfilePicture(USER, FILE),
    ).rejects.toMatchObject({ code: 'PROFILE_NOT_FOUND' });

    expect(cloudinaryMock.deleteImage).toHaveBeenCalledWith({
      publicId: 'profiles/42/avatar_new',
      invalidate: true,
    });
  });

  it('clears the profile picture idempotently', async () => {
    const { service, repositoryMock, cloudinaryMock, log } = createSut();
    repositoryMock.clearProfilePicture.mockResolvedValue({
      previous_public_id: 'profiles/42/avatar_old',
      previous_url: 'https://cdn.example/avatar_old.webp',
    });
    cloudinaryMock.deleteImage.mockResolvedValue({
      public_id: 'profiles/42/avatar_old',
      deleted: true,
      result: 'ok',
    });

    await service.deleteMyProfilePicture(USER);

    expect(cloudinaryMock.deleteImage).toHaveBeenCalledWith({
      publicId: 'profiles/42/avatar_old',
      invalidate: true,
    });
    expect(log).toHaveBeenCalledWith(
      { userId: '42' },
      'Profile picture removed',
    );
  });

  it('merges preferences and returns the stored object', async () => {
    const { service, repositoryMock, log } = createSut();
    repositoryMock.mergeProfilePreferences.mockResolvedValue({
      preferences: { budget: 6000, location: { city: 'Cairo' } },
      updated_at: new Date('2026-12-02T10:00:00.000Z'),
    });

    const dto = { budget: 6000 } as PatchProfilePreferencesDto;
    const result = await service.patchMyPreferences(USER, dto);

    expect(repositoryMock.mergeProfilePreferences).toHaveBeenCalledWith({
      userId: 42n,
      patch: { budget: 6000 },
    });
    expect(result).toMatchObject({
      preferences: { budget: 6000, location: { city: 'Cairo' } },
      updated_at: '2026-12-02T10:00:00.000Z',
    });
    expect(log).toHaveBeenCalledWith(
      { userId: '42' },
      'Profile preferences updated',
    );
  });
});
