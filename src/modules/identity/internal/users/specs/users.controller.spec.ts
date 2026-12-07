import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../public/auth.types.js';
import type {
  ListHousematesQueryDto,
  PatchMyHousemateDto,
  PatchMyProfileDto,
  PutMyProfileDto,
  UserIdParamDto,
} from '../dto/users.dto.js';
import { UsersController } from '../users.controller.js';
import type { UsersService } from '../users.service.js';

const USER: AuthenticatedUser = {
  userId: '42',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'standard',
  roles: ['standard'],
};

function createSut() {
  const serviceMock = {
    getMyProfile: vi.fn(),
    putMyProfile: vi.fn(),
    patchMyProfile: vi.fn(),
    updateMyProfilePicture: vi.fn(),
    deleteMyProfilePicture: vi.fn(),
    patchMyHousemate: vi.fn(),
    listHousemates: vi.fn(),
    getUserProfile: vi.fn(),
    getMyLandlordProfile: vi.fn(),
  };
  const controller = new UsersController(
    serviceMock as unknown as UsersService,
  );

  return { controller, serviceMock };
}

describe('UsersController', () => {
  it('delegates GET /me/profile', async () => {
    const { controller, serviceMock } = createSut();
    const response = { user_id: '42' };
    serviceMock.getMyProfile.mockResolvedValue(response);

    await expect(controller.getMyProfile(USER)).resolves.toBe(response);
    expect(serviceMock.getMyProfile).toHaveBeenCalledWith(USER);
  });

  it('delegates PUT /me/profile', async () => {
    const { controller, serviceMock } = createSut();
    const dto = { display_name: 'Nour' } as PutMyProfileDto;
    const response = { user_id: '42' };
    serviceMock.putMyProfile.mockResolvedValue(response);

    await expect(controller.putMyProfile(USER, dto)).resolves.toBe(response);
    expect(serviceMock.putMyProfile).toHaveBeenCalledWith(USER, dto);
  });

  it('delegates PATCH /me/profile', async () => {
    const { controller, serviceMock } = createSut();
    const dto = { location: 'Cairo' } as PatchMyProfileDto;
    const response = { user_id: '42' };
    serviceMock.patchMyProfile.mockResolvedValue(response);

    await expect(controller.patchMyProfile(USER, dto)).resolves.toBe(response);
    expect(serviceMock.patchMyProfile).toHaveBeenCalledWith(USER, dto);
  });

  it('delegates PATCH /me/profile/picture', async () => {
    const { controller, serviceMock } = createSut();
    const file = undefined;
    const response = { profile_picture_url: null };
    serviceMock.updateMyProfilePicture.mockResolvedValue(response);

    await expect(controller.updateMyProfilePicture(USER, file)).resolves.toBe(
      response,
    );
    expect(serviceMock.updateMyProfilePicture).toHaveBeenCalledWith(USER, file);
  });

  it('delegates DELETE /me/profile/picture', async () => {
    const { controller, serviceMock } = createSut();
    serviceMock.deleteMyProfilePicture.mockResolvedValue(undefined);

    await expect(controller.deleteMyProfilePicture(USER)).resolves.toBe(
      undefined,
    );
    expect(serviceMock.deleteMyProfilePicture).toHaveBeenCalledWith(USER);
  });

  it('delegates PATCH /me/profile/housemate', async () => {
    const { controller, serviceMock } = createSut();
    const dto = { open_to_housemates: true } as PatchMyHousemateDto;
    const response = { open_to_housemates: true };
    serviceMock.patchMyHousemate.mockResolvedValue(response);

    await expect(controller.patchMyHousemate(USER, dto)).resolves.toBe(
      response,
    );
    expect(serviceMock.patchMyHousemate).toHaveBeenCalledWith(USER, dto);
  });

  it('delegates GET /users/housemates', async () => {
    const { controller, serviceMock } = createSut();
    const query = { limit: 10, ok_with_pets: true } as ListHousematesQueryDto;
    const response = { items: [], next_cursor: null, has_more: false };
    serviceMock.listHousemates.mockResolvedValue(response);

    await expect(controller.listHousemates(USER, query)).resolves.toBe(
      response,
    );
    expect(serviceMock.listHousemates).toHaveBeenCalledWith(USER, query);
  });

  it('delegates GET /users/:userId/profile', async () => {
    const { controller, serviceMock } = createSut();
    const params = { userId: '99' } as UserIdParamDto;
    const response = { user_id: '99', is_public: false };
    serviceMock.getUserProfile.mockResolvedValue(response);

    await expect(controller.getUserProfile(USER, params)).resolves.toBe(
      response,
    );
    expect(serviceMock.getUserProfile).toHaveBeenCalledWith(USER, '99');
  });

  it('delegates GET /me/landlord', async () => {
    const { controller, serviceMock } = createSut();
    const response = { landlord_id: '42', owner_type: 'individual' };
    serviceMock.getMyLandlordProfile.mockResolvedValue(response);

    await expect(controller.getMyLandlordProfile(USER)).resolves.toBe(response);
    expect(serviceMock.getMyLandlordProfile).toHaveBeenCalledWith(USER);
  });
});
