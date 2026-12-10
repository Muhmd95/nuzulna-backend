import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentUser,
  Roles,
} from '../../../identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import {
  AdminAccountResponseDto,
  AdminIdParamDto,
  AdminListAdminsQueryDto,
  AdminListAdminsResponseDto,
  AdminListModeratorsQueryDto,
  AdminListModeratorsResponseDto,
  AdminListStaffQueryDto,
  AdminListStaffResponseDto,
  AdminListUsersQueryDto,
  AdminListUsersResponseDto,
  AdminModeratorIdParamDto,
  AdminStaffIdParamDto,
  AdminUpdateUserDto,
  AdminUpdateUserStatusDto,
  AdminUserIdParamDto,
  AdminUserResponseDto,
  CreateAdminDto,
  CreateModeratorDto,
  CreateStaffDto,
  ModeratorResponseDto,
  StaffResponseDto,
  UpdateModeratorDto,
  UpdateStaffDto,
} from './dto/management.dto.js';
import { ManagementService } from './management.service.js';

/** Super-admin endpoints for user moderation and staff, moderator, and admin provisioning. */
@ApiTags('Admin')
@ApiBearerAuth('JWT-auth')
@Roles('admin')
@Controller('admin')
export class ManagementController {
  constructor(
    @Inject(ManagementService)
    private readonly service: ManagementService,
  ) {}

  // =========================================================
  // Users (/admin/users)
  // =========================================================

  @Get('users')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List and filter all users' })
  @ApiResponse({ status: HttpStatus.OK, type: AdminListUsersResponseDto })
  async listUsers(
    @Query() query: AdminListUsersQueryDto,
  ): Promise<AdminListUsersResponseDto> {
    return this.service.listUsers(query);
  }

  @Get('users/:userId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get user account details' })
  @ApiParam({ name: 'userId', description: 'Target user ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AdminUserResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'User not found' })
  async getUserById(
    @Param() params: AdminUserIdParamDto,
  ): Promise<AdminUserResponseDto> {
    return this.service.getUserById(params.userId);
  }

  @Patch('users/:userId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Edit core user fields' })
  @ApiParam({ name: 'userId', description: 'Target user ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AdminUserResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'User not found' })
  @ApiResponse({ status: HttpStatus.CONFLICT, description: 'Duplicate field' })
  async updateUser(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AdminUserIdParamDto,
    @Body() dto: AdminUpdateUserDto,
  ): Promise<AdminUserResponseDto> {
    return this.service.updateUser(actor, params.userId, dto);
  }

  @Patch('users/:userId/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change user account status' })
  @ApiParam({ name: 'userId', description: 'Target user ID' })
  @ApiResponse({ status: HttpStatus.OK, type: AdminUserResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'User not found' })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Cannot restrict own admin account or last active admin',
  })
  async updateUserStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AdminUserIdParamDto,
    @Body() dto: AdminUpdateUserStatusDto,
  ): Promise<AdminUserResponseDto> {
    return this.service.updateUserStatus(actor, params.userId, dto);
  }

  @Delete('users/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Permanently delete a user' })
  @ApiParam({ name: 'userId', description: 'Target user ID' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: 'User deleted' })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'User not found' })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'User has restricting records or is self / last active admin',
  })
  async deleteUser(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AdminUserIdParamDto,
  ): Promise<void> {
    await this.service.deleteUser(actor, params.userId);
  }

  @Delete('users/:userId/lockout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Clear failed login attempts and unlock account' })
  @ApiParam({ name: 'userId', description: 'Target user ID' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Account lockout cleared',
  })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'User not found' })
  async clearUserLockout(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AdminUserIdParamDto,
  ): Promise<void> {
    await this.service.clearUserLockout(actor, params.userId);
  }

  // =========================================================
  // Staff (/admin/staff)
  // =========================================================

  @Post('staff')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a staff account (active immediately)' })
  @ApiResponse({ status: HttpStatus.CREATED, type: StaffResponseDto })
  @ApiResponse({ status: HttpStatus.CONFLICT, description: 'Duplicate field' })
  async createStaff(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateStaffDto,
  ): Promise<StaffResponseDto> {
    return this.service.createStaff(actor, dto);
  }

  @Get('staff')
  @Roles('admin', 'moderator')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List staff members (admin and moderator)' })
  @ApiResponse({ status: HttpStatus.OK, type: AdminListStaffResponseDto })
  async listStaff(
    @Query() query: AdminListStaffQueryDto,
  ): Promise<AdminListStaffResponseDto> {
    return this.service.listStaff(query);
  }

  @Patch('staff/:staffId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update staff details' })
  @ApiParam({ name: 'staffId', description: 'Staff user ID' })
  @ApiResponse({ status: HttpStatus.OK, type: StaffResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'Staff not found' })
  async updateStaff(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AdminStaffIdParamDto,
    @Body() dto: UpdateStaffDto,
  ): Promise<StaffResponseDto> {
    return this.service.updateStaff(actor, params.staffId, dto);
  }

  @Delete('staff/:staffId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Offboard staff member (set status to inactive)' })
  @ApiParam({ name: 'staffId', description: 'Staff user ID' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: 'Staff inactive' })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'Staff not found' })
  async offboardStaff(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AdminStaffIdParamDto,
  ): Promise<void> {
    await this.service.offboardStaff(actor, params.staffId);
  }

  // =========================================================
  // Moderators (/admin/moderators)
  // =========================================================

  @Post('moderators')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a moderator account (active immediately)' })
  @ApiResponse({ status: HttpStatus.CREATED, type: ModeratorResponseDto })
  @ApiResponse({ status: HttpStatus.CONFLICT, description: 'Duplicate field' })
  async createModerator(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateModeratorDto,
  ): Promise<ModeratorResponseDto> {
    return this.service.createModerator(actor, dto);
  }

  @Get('moderators')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List moderators' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: AdminListModeratorsResponseDto,
  })
  async listModerators(
    @Query() query: AdminListModeratorsQueryDto,
  ): Promise<AdminListModeratorsResponseDto> {
    return this.service.listModerators(query);
  }

  @Patch('moderators/:moderatorId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update moderator scope or permission flags' })
  @ApiParam({ name: 'moderatorId', description: 'Moderator user ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ModeratorResponseDto })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Moderator not found',
  })
  async updateModerator(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AdminModeratorIdParamDto,
    @Body() dto: UpdateModeratorDto,
  ): Promise<ModeratorResponseDto> {
    return this.service.updateModerator(actor, params.moderatorId, dto);
  }

  @Delete('moderators/:moderatorId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Revoke moderator role and revert user to standard',
  })
  @ApiParam({ name: 'moderatorId', description: 'Moderator user ID' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Moderator revoked',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Moderator not found',
  })
  async revokeModerator(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AdminModeratorIdParamDto,
  ): Promise<void> {
    await this.service.revokeModerator(actor, params.moderatorId);
  }

  // =========================================================
  // Admins (/admin/admins)
  // =========================================================

  @Post('admins')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a super-admin account (active immediately)',
  })
  @ApiResponse({ status: HttpStatus.CREATED, type: AdminAccountResponseDto })
  @ApiResponse({ status: HttpStatus.CONFLICT, description: 'Duplicate field' })
  async createAdmin(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateAdminDto,
  ): Promise<AdminAccountResponseDto> {
    return this.service.createAdmin(actor, dto);
  }

  @Get('admins')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List super-admin accounts' })
  @ApiResponse({ status: HttpStatus.OK, type: AdminListAdminsResponseDto })
  async listAdmins(
    @Query() query: AdminListAdminsQueryDto,
  ): Promise<AdminListAdminsResponseDto> {
    return this.service.listAdmins(query);
  }

  @Delete('admins/:adminId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Demote a super-admin to standard role' })
  @ApiParam({ name: 'adminId', description: 'Admin user ID' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: 'Admin demoted' })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'Admin not found' })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Cannot demote self or last active admin',
  })
  async demoteAdmin(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: AdminIdParamDto,
  ): Promise<void> {
    await this.service.demoteAdmin(actor, params.adminId);
  }
}
