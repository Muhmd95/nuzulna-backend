import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { createImageMulterOptions } from '../../../../platform/cloudinary/multer.config.js';
import { ThrottleUpload } from '../../../../platform/rate-limit/rate-limit.decorators.js';
import {
  CurrentUser,
  Public,
  Roles,
} from '../../../identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import {
  SaveTourDto,
  TourApartmentIdParamDto,
  TourNodeParamsDto,
  TourResponseDto,
  UploadPanoramaBodyDto,
  UploadPanoramaResponseDto,
} from './dto/tours.dto.js';
import { ToursService, type UploadPanoramaFiles } from './tours.service.js';

@ApiTags('Properties - Virtual Tours')
@Controller()
export class ToursController {
  constructor(@Inject(ToursService) private readonly service: ToursService) {}

  @Public()
  @Get('apartments/:apartmentId/tour')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get the published 360° virtual tour for an apartment',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: TourResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId format',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Published virtual tour not found',
  })
  async getPublicTour(
    @Param() params: TourApartmentIdParamDto,
  ): Promise<TourResponseDto> {
    return this.service.getPublicTour(params.apartmentId);
  }

  @Roles('landlord', 'admin')
  @Get('landlord/apartments/:apartmentId/tour')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Get the virtual tour (draft or published) for an owned apartment',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: TourResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId format',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Apartment owner or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment or virtual tour not found',
  })
  async getEditorTour(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: TourApartmentIdParamDto,
  ): Promise<TourResponseDto> {
    return this.service.getEditorTour(user, params.apartmentId);
  }

  @Roles('landlord', 'admin')
  @Put('apartments/:apartmentId/tour')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Save draft or publish the virtual tour for an owned apartment',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiResponse({ status: HttpStatus.OK, type: TourResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid tour graph or asset URLs',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Apartment owner or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  async saveTour(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: TourApartmentIdParamDto,
    @Body() dto: SaveTourDto,
  ): Promise<TourResponseDto> {
    return this.service.saveTour(user, params.apartmentId, dto);
  }

  @Roles('landlord', 'admin')
  @ThrottleUpload()
  @Post('apartments/:apartmentId/tour/panoramas')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Upload a 360° room panorama (and optional thumbnail) for a tour',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'file', maxCount: 1 },
        { name: 'thumbnail', maxCount: 1 },
      ],
      createImageMulterOptions({ maxFiles: 2 }),
    ),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: '2:1 equirectangular 360° image (jpeg, png, webp, avif)',
        },
        thumbnail: {
          type: 'string',
          format: 'binary',
          description: 'Optional room thumbnail image (jpeg, png, webp, avif)',
        },
        node_id: {
          type: 'string',
          description: 'Optional existing node_id to replace',
        },
      },
    },
  })
  @ApiResponse({ status: HttpStatus.CREATED, type: UploadPanoramaResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Missing file, invalid aspect ratio, or unsupported format',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Apartment owner or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment not found',
  })
  @ApiResponse({
    status: HttpStatus.PAYLOAD_TOO_LARGE,
    description: 'Image exceeds configured upload size limit',
  })
  async uploadPanorama(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: TourApartmentIdParamDto,
    @UploadedFiles() files: UploadPanoramaFiles | undefined,
    @Body() dto: UploadPanoramaBodyDto,
  ): Promise<UploadPanoramaResponseDto> {
    return this.service.uploadPanorama(user, params.apartmentId, files, dto);
  }

  @Roles('landlord', 'admin')
  @Delete('apartments/:apartmentId/tour/panoramas/:nodeId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Delete a uploaded room panorama and clean up its tour links',
  })
  @ApiParam({ name: 'apartmentId', description: 'Apartment ID' })
  @ApiParam({ name: 'nodeId', description: 'Virtual tour room node ID' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Panorama asset deleted',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid apartmentId or nodeId format',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Apartment owner or admin access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Apartment or panorama asset not found',
  })
  async deletePanorama(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: TourNodeParamsDto,
  ): Promise<void> {
    await this.service.deletePanorama(user, params.apartmentId, params.nodeId);
  }
}
