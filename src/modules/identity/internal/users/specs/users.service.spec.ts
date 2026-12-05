import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import type { CloudinaryService } from '../../../../../platform/cloudinary/cloudinary.service.js';
import type { MulterUploadedFile } from '../../../../../platform/cloudinary/cloudinary.types.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { AuthenticatedUser } from '../../../public/auth.types.js';
import type {
  PatchMyProfileDto,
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

  it('throws PROFILE_NOT_FOUND when the profile does not exist', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findProfileByUserId.mockResolvedValue(null);

    await expect(service.getMyProfile(USER)).rejects.toMatchObject({
      code: 'PROFILE_NOT_FOUND',
      category: 'NOT_FOUND',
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

});
