import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Patch,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { MulterUploadedFile } from '../../../../platform/cloudinary/cloudinary.types.js';
import { createImageMulterOptions } from '../../../../platform/cloudinary/multer.config.js';
import { CurrentUser } from '../../public/auth.decorators.js';
import type { AuthenticatedUser } from '../../public/auth.types.js';
import {
  PatchMyProfileDto,
  ProfilePictureResponseDto,
  ProfileResponseDto,
  PutMyProfileDto,
} from './dto/users.dto.js';
import { UsersService } from './users.service.js';

/** End-user account, profile, housemate discovery, and landlord self-service endpoints. */
@ApiTags('Identity - Profiles')
@Controller()
export class UsersController {
  constructor(
    @Inject(UsersService)
    private readonly service: UsersService,
  ) {}

  @Get('me/profile')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Get the authenticated user profile' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ProfileResponseDto,
    description: 'Profile with spoken languages',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing, invalid, or expired Bearer access token',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Profile has not been created yet',
  })
  async getMyProfile(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProfileResponseDto> {
    return this.service.getMyProfile(user);
  }

  @Put('me/profile')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Create or fully replace the authenticated user profile',
    description:
      'The first successful save creates the profile; a database trigger moves an incomplete account to active.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ProfileResponseDto,
    description: 'Saved profile with spoken languages',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing, invalid, or expired Bearer access token',
  })
  async putMyProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PutMyProfileDto,
  ): Promise<ProfileResponseDto> {
    return this.service.putMyProfile(user, dto);
  }

  @Patch('me/profile')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Partially update the authenticated user profile',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ProfileResponseDto,
    description: 'Updated profile with spoken languages',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing, invalid, or expired Bearer access token',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Profile has not been created yet',
  })
  async patchMyProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PatchMyProfileDto,
  ): Promise<ProfileResponseDto> {
    return this.service.patchMyProfile(user, dto);
  }

  @Patch('me/profile/picture')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Upload or replace the authenticated user profile picture',
    description:
      'Accepts a multipart image under the `file` field, stores it in Cloudinary, and removes the previous asset.',
  })
  @UseInterceptors(FileInterceptor('file', createImageMulterOptions()))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'Profile picture image',
        },
      },
    },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ProfilePictureResponseDto,
    description: 'Profile picture stored',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Missing or unsupported image file',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing, invalid, or expired Bearer access token',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Profile has not been created yet',
  })
  @ApiResponse({
    status: HttpStatus.PAYLOAD_TOO_LARGE,
    description: 'Image exceeds the configured upload size limit',
  })
  async updateMyProfilePicture(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: MulterUploadedFile | undefined,
  ): Promise<ProfilePictureResponseDto> {
    return this.service.updateMyProfilePicture(user, file);
  }

  @Delete('me/profile/picture')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Delete the authenticated user profile picture',
    description:
      'Clears the stored URL and Cloudinary asset key, then removes the remote asset when possible.',
  })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Profile picture cleared',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing, invalid, or expired Bearer access token',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Profile has not been created yet',
  })
  async deleteMyProfilePicture(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.service.deleteMyProfilePicture(user);
  }
}
