import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import type { CloudinaryService } from '../../../../../platform/cloudinary/cloudinary.service.js';
import type { MulterUploadedFile } from '../../../../../platform/cloudinary/cloudinary.types.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { AuthenticatedUser } from '../../../public/auth.types.js';
import type {
  PatchMyHousemateDto,
  PatchMyProfileDto,
  PutMyProfileDto,
} from '../dto/users.dto.js';
import type { UsersRepository } from '../users.repository.js';
import { UsersService } from '../users.service.js';
import type { LandlordProfileRecord, ProfileRecord } from '../users.types.js';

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
    ok_with_smoking: null,
    ok_with_pets: null,
    ok_with_guests: null,
    ok_with_late_hours: null,
    workplace: null,
    rating_value: null,
    created_at: new Date('2026-12-01T10:00:00.000Z'),
    updated_at: new Date('2026-12-02T10:00:00.000Z'),
    profile_languages: [],
    phone_number: null,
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
    updateHousemateStatus: vi.fn(),
    findLandlordByUserId: vi.fn(),
    findProfileForMatching: vi.fn(),
    findPublicPeopleKeyset: vi.fn(),
    findPublicUserSummaries: vi.fn(),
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
        ok_with_smoking: false,
        ok_with_pets: true,
      }),
    );

    const result = await service.getMyProfile(USER);

    expect(repositoryMock.findProfileByUserId).toHaveBeenCalledWith(42n);
    expect(result).toMatchObject({
      user_id: '42',
      display_name: 'Nour',
      first_name: 'Nour',
      profile_languages: ['arabic', 'english'],
      ok_with_smoking: false,
      ok_with_pets: true,
      ok_with_guests: null,
      ok_with_late_hours: null,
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
      okWithSmoking: null,
      okWithPets: null,
      okWithGuests: null,
      okWithLateHours: null,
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

  it('sets open_to_housemates explicitly without toggling', async () => {
    const { service, repositoryMock, log } = createSut();
    repositoryMock.updateHousemateStatus.mockResolvedValue(
      profileRecord({ open_to_housemates: true }),
    );

    const dto = { open_to_housemates: true } as PatchMyHousemateDto;
    const result = await service.patchMyHousemate(USER, dto);

    expect(repositoryMock.updateHousemateStatus).toHaveBeenCalledWith({
      userId: 42n,
      openToHousemates: true,
    });
    expect(result).toMatchObject({
      user_id: '42',
      open_to_housemates: true,
    });
    expect(log).toHaveBeenCalledWith(
      { userId: '42', openToHousemates: true },
      'Housemate visibility updated',
    );
  });

  it('returns reduced payload for non-owners when profile is private and full payload for owner', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findProfileByUserId.mockResolvedValue(
      profileRecord({
        user_id: 99n,
        display_name: 'Private User',
        first_name: 'Secret',
        location: 'Cairo',
        is_public: false,
      }),
    );

    const nonOwnerView = await service.getUserProfile(USER, '99');
    expect(nonOwnerView).toEqual({
      user_id: '99',
      display_name: 'Private User',
      is_public: false,
      profile_picture_url: null,
      rating_value: null,
    });
    expect('first_name' in nonOwnerView).toBe(false);

    const adminNonOwner: AuthenticatedUser = {
      ...USER,
      roleType: 'admin',
      roles: ['admin'],
    };
    const adminView = await service.getUserProfile(adminNonOwner, '99');
    expect('first_name' in adminView).toBe(false);

    const ownerCaller: AuthenticatedUser = {
      ...USER,
      userId: '99',
    };
    const ownerView = await service.getUserProfile(ownerCaller, '99');
    expect(ownerView).toMatchObject({
      user_id: '99',
      first_name: 'Secret',
      location: 'Cairo',
      is_public: false,
    });
  });

  it('returns landlord profile from DB and rejects non-landlords without DB row', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findLandlordByUserId.mockResolvedValueOnce(null);

    await expect(service.getMyLandlordProfile(USER)).rejects.toMatchObject({
      code: 'LANDLORD_ROLE_REQUIRED',
      category: 'FORBIDDEN',
    });

    const landlordCaller: AuthenticatedUser = {
      ...USER,
      roleType: 'landlord',
      roles: ['landlord'],
    };
    repositoryMock.findLandlordByUserId.mockResolvedValueOnce(null);
    await expect(
      service.getMyLandlordProfile(landlordCaller),
    ).rejects.toMatchObject({
      code: 'LANDLORD_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    const landlordRow: LandlordProfileRecord = {
      landlord_id: 42n,
      owner_type: 'agency',
      business_name: 'Nuzulna Homes',
      business_phone: '01000000000',
      registration_no: 'REG-1',
      about: 'Trusted agency',
      created_at: new Date('2026-12-01T10:00:00.000Z'),
      updated_at: new Date('2026-12-02T10:00:00.000Z'),
    };
    repositoryMock.findLandlordByUserId.mockResolvedValueOnce(landlordRow);

    await expect(service.getMyLandlordProfile(landlordCaller)).resolves.toEqual(
      {
        landlord_id: '42',
        owner_type: 'agency',
        business_name: 'Nuzulna Homes',
        business_phone: '01000000000',
        registration_no: 'REG-1',
        about: 'Trusted agency',
        created_at: '2026-12-01T10:00:00.000Z',
        updated_at: '2026-12-02T10:00:00.000Z',
      },
    );
  });

  it('maps matching profiles, public people pages, and public user summaries for IdentityFacade', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.findProfileForMatching.mockResolvedValue({
      user_id: 42n,
      display_name: 'Nour',
      first_name: 'Nour',
      second_name: null,
      about: 'Quiet student',
      location: 'Cairo',
      is_public: true,
      profile_picture_url: null,
      open_to_housemates: true,
      ok_with_smoking: false,
      ok_with_pets: true,
      ok_with_guests: true,
      ok_with_late_hours: false,
      workplace: 'Cairo University',
      rating_value: null,
      preferences: { study_hours: 'evening' },
      created_at: new Date('2026-12-01T10:00:00.000Z'),
      updated_at: new Date('2026-12-02T10:00:00.000Z'),
      profile_languages: [{ language: 'arabic' }],
    });

    await expect(
      service.getProfileForMatchingForFacade('42'),
    ).resolves.toMatchObject({
      userId: '42',
      displayName: 'Nour',
      preferences: { study_hours: 'evening' },
      profileLanguages: ['arabic'],
    });

    repositoryMock.findPublicPeopleKeyset.mockResolvedValue({
      items: [
        {
          user_id: 99n,
          display_name: 'Salma',
          first_name: null,
          second_name: null,
          about: null,
          location: 'Maadi',
          is_public: true,
          profile_picture_url: null,
          open_to_housemates: false,
          ok_with_smoking: false,
          ok_with_pets: null,
          ok_with_guests: null,
          ok_with_late_hours: null,
          workplace: null,
          rating_value: null,
          preferences: ['invalid-non-object'],
          created_at: new Date('2026-12-03T10:00:00.000Z'),
          updated_at: new Date('2026-12-03T10:00:00.000Z'),
          profile_languages: [],
        },
      ],
      hasMore: true,
    });

    await expect(
      service.findPublicPeopleForFacade({
        excludeUserId: '42',
        query: 'Salma',
        limit: 1,
      }),
    ).resolves.toMatchObject({
      hasMore: true,
      nextCursor: {
        afterCreatedAt: '2026-12-03T10:00:00.000Z',
        afterUserId: '99',
      },
      items: [{ userId: '99', preferences: {} }],
    });

    repositoryMock.findPublicUserSummaries.mockResolvedValue([
      {
        user_id: 7n,
        user_name: 'omar7',
        profiles: null,
      },
    ]);

    const summaries = await service.getPublicUserSummariesForFacade(['7', '7']);
    expect(repositoryMock.findPublicUserSummaries).toHaveBeenCalledWith([7n]);
    expect(summaries.get('7')).toEqual({
      userId: '7',
      displayName: 'omar7',
      profilePictureUrl: null,
      ratingValue: null,
    });
  });

  it('forwards rating filters/sorting and includes afterRating only when sortBy is rating', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findPublicPeopleKeyset.mockResolvedValueOnce({
      items: [
        {
          user_id: 99n,
          display_name: 'Salma',
          first_name: null,
          second_name: null,
          about: null,
          location: null,
          is_public: true,
          profile_picture_url: null,
          open_to_housemates: true,
          ok_with_smoking: null,
          ok_with_pets: null,
          ok_with_guests: null,
          ok_with_late_hours: null,
          workplace: null,
          rating_value: null,
          preferences: {},
          created_at: new Date('2026-12-03T10:00:00.000Z'),
          updated_at: new Date('2026-12-03T10:00:00.000Z'),
          profile_languages: [],
        },
      ],
      hasMore: true,
    });

    const page = await service.findPublicPeopleForFacade({
      excludeUserId: '42',
      minRating: 0,
      maxRating: 5,
      sortBy: 'rating',
      sortDir: 'asc',
      afterRating: 0,
      afterCreatedAt: '2026-12-04T10:00:00.000Z',
      afterUserId: '100',
      limit: 1,
    });

    expect(repositoryMock.findPublicPeopleKeyset).toHaveBeenCalledWith({
      excludeUserId: 42n,
      minRating: 0,
      maxRating: 5,
      sortBy: 'rating',
      sortDir: 'asc',
      afterRating: 0,
      afterCreatedAt: new Date('2026-12-04T10:00:00.000Z'),
      afterUserId: 100n,
      limit: 1,
    });
    expect(page.nextCursor).toEqual({
      afterCreatedAt: '2026-12-03T10:00:00.000Z',
      afterUserId: '99',
      afterRating: null,
    });
  });
});
