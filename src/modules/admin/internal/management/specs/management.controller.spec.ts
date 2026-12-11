import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { PropertiesFacade } from '../../../../properties/properties.facade.js';
import type {
  CreateAmenityDto,
  UpdateAmenityDto,
} from '../../../../properties/public/amenities.dto.js';
import type {
  AdminListUsersQueryDto,
  AdminUpdateUserDto,
  AdminUpdateUserStatusDto,
  CreateAdminDto,
  CreateModeratorDto,
  CreateStaffDto,
  UpdateModeratorDto,
  UpdateStaffDto,
} from '../dto/management.dto.js';
import { ManagementController } from '../management.controller.js';
import type { ManagementService } from '../management.service.js';

const ADMIN_ACTOR: AuthenticatedUser = {
  userId: '1',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'admin',
  roles: ['admin'],
};

function createSut() {
  const serviceMock = {
    listUsers: vi.fn(),
    getUserById: vi.fn(),
    updateUser: vi.fn(),
    updateUserStatus: vi.fn(),
    deleteUser: vi.fn(),
    clearUserLockout: vi.fn(),
    createStaff: vi.fn(),
    listStaff: vi.fn(),
    updateStaff: vi.fn(),
    offboardStaff: vi.fn(),
    createModerator: vi.fn(),
    listModerators: vi.fn(),
    updateModerator: vi.fn(),
    revokeModerator: vi.fn(),
    createAdmin: vi.fn(),
    listAdmins: vi.fn(),
    demoteAdmin: vi.fn(),
  };

  const propertiesFacadeMock = {
    createAmenity: vi.fn(),
    updateAmenity: vi.fn(),
    deleteAmenity: vi.fn(),
  };

  return {
    controller: new ManagementController(
      serviceMock as unknown as ManagementService,
      propertiesFacadeMock as unknown as PropertiesFacade,
    ),
    serviceMock,
    propertiesFacadeMock,
  };
}

describe('ManagementController', () => {
  it('delegates user moderation endpoints', async () => {
    const { controller, serviceMock } = createSut();
    const listQuery = { limit: 20 } as AdminListUsersQueryDto;
    const updateDto = { user_name: 'updated_name' } as AdminUpdateUserDto;
    const statusDto = {
      account_status: 'suspended',
    } as AdminUpdateUserStatusDto;

    await controller.listUsers(listQuery);
    await controller.getUserById({ userId: '5' });
    await controller.updateUser(ADMIN_ACTOR, { userId: '5' }, updateDto);
    await controller.updateUserStatus(ADMIN_ACTOR, { userId: '5' }, statusDto);
    await controller.deleteUser(ADMIN_ACTOR, { userId: '5' });
    await controller.clearUserLockout(ADMIN_ACTOR, { userId: '5' });

    expect(serviceMock.listUsers).toHaveBeenCalledWith(listQuery);
    expect(serviceMock.getUserById).toHaveBeenCalledWith('5');
    expect(serviceMock.updateUser).toHaveBeenCalledWith(
      ADMIN_ACTOR,
      '5',
      updateDto,
    );
    expect(serviceMock.updateUserStatus).toHaveBeenCalledWith(
      ADMIN_ACTOR,
      '5',
      statusDto,
    );
    expect(serviceMock.deleteUser).toHaveBeenCalledWith(ADMIN_ACTOR, '5');
    expect(serviceMock.clearUserLockout).toHaveBeenCalledWith(ADMIN_ACTOR, '5');
  });

  it('delegates staff, moderator, and admin endpoints', async () => {
    const { controller, serviceMock } = createSut();
    const staffDto = { user_name: 'staff_1' } as CreateStaffDto;
    const updateStaffDto = { salary: 9000 } as UpdateStaffDto;
    const modDto = { user_name: 'mod_1' } as CreateModeratorDto;
    const updateModDto = { can_manage_users: false } as UpdateModeratorDto;
    const adminDto = { user_name: 'admin_2' } as CreateAdminDto;

    await controller.createStaff(ADMIN_ACTOR, staffDto);
    await controller.updateStaff(
      ADMIN_ACTOR,
      { staffId: '10' },
      updateStaffDto,
    );
    await controller.offboardStaff(ADMIN_ACTOR, { staffId: '10' });
    await controller.createModerator(ADMIN_ACTOR, modDto);
    await controller.updateModerator(
      ADMIN_ACTOR,
      { moderatorId: '11' },
      updateModDto,
    );
    await controller.revokeModerator(ADMIN_ACTOR, { moderatorId: '11' });
    await controller.createAdmin(ADMIN_ACTOR, adminDto);
    await controller.demoteAdmin(ADMIN_ACTOR, { adminId: '12' });

    expect(serviceMock.createStaff).toHaveBeenCalledWith(ADMIN_ACTOR, staffDto);
    expect(serviceMock.updateStaff).toHaveBeenCalledWith(
      ADMIN_ACTOR,
      '10',
      updateStaffDto,
    );
    expect(serviceMock.offboardStaff).toHaveBeenCalledWith(ADMIN_ACTOR, '10');
    expect(serviceMock.createModerator).toHaveBeenCalledWith(
      ADMIN_ACTOR,
      modDto,
    );
    expect(serviceMock.updateModerator).toHaveBeenCalledWith(
      ADMIN_ACTOR,
      '11',
      updateModDto,
    );
    expect(serviceMock.revokeModerator).toHaveBeenCalledWith(ADMIN_ACTOR, '11');
    expect(serviceMock.createAdmin).toHaveBeenCalledWith(ADMIN_ACTOR, adminDto);
    expect(serviceMock.demoteAdmin).toHaveBeenCalledWith(ADMIN_ACTOR, '12');
  });

  it('delegates admin amenity catalog endpoints to PropertiesFacade', async () => {
    const { controller, propertiesFacadeMock } = createSut();
    const createDto = {
      name: 'Wi-Fi',
      category: 'connectivity',
    } as CreateAmenityDto;
    const updateDto = { name: 'Fiber Wi-Fi' } as UpdateAmenityDto;

    await controller.createAmenity(ADMIN_ACTOR, createDto);
    await controller.updateAmenity(ADMIN_ACTOR, { amenityId: '3' }, updateDto);
    await controller.deleteAmenity(ADMIN_ACTOR, { amenityId: '3' });

    expect(propertiesFacadeMock.createAmenity).toHaveBeenCalledWith(
      ADMIN_ACTOR,
      createDto,
    );
    expect(propertiesFacadeMock.updateAmenity).toHaveBeenCalledWith(
      ADMIN_ACTOR,
      '3',
      updateDto,
    );
    expect(propertiesFacadeMock.deleteAmenity).toHaveBeenCalledWith(
      ADMIN_ACTOR,
      '3',
    );
  });
});
