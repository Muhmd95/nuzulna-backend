import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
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
  AssignExtensionDto,
  ContractIdParamDto,
  CreateExtensionDto,
  ExtensionDecisionNoteDto,
  ExtensionRequestResponseDto,
  ListExtensionsResponseDto,
  ListLandlordExtensionsQueryDto,
  ListModerationExtensionsQueryDto,
  ListMyExtensionsQueryDto,
  ListStaffExtensionsQueryDto,
  RequestIdParamDto,
} from './dto/extensions.dto.js';
import { ExtensionsService } from './extensions.service.js';

@ApiTags('Rentals - Extensions')
@ApiBearerAuth('JWT-auth')
@Controller('rentals')
export class ExtensionsController {
  constructor(
    @Inject(ExtensionsService)
    private readonly service: ExtensionsService,
  ) {}

  // =========================================================
  // Tenant (Standard) Endpoints
  // =========================================================

  @Roles('standard')
  @Post('contracts/:contractId/extensions')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Submit a lease extension request for an active contract (with pre-flight availability check)',
  })
  @ApiParam({ name: 'contractId', description: 'Active contract ID' })
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: ExtensionRequestResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'Contract not active, open extension already exists, or listing unavailable',
  })
  async submitExtension(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ContractIdParamDto,
    @Body() dto: CreateExtensionDto,
  ): Promise<ExtensionRequestResponseDto> {
    return this.service.submitExtension(actor, params.contractId, dto);
  }

  @Roles('standard')
  @Get('extensions/me')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List caller lease extension requests (keyset paginated)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListExtensionsResponseDto,
  })
  async listMyExtensions(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListMyExtensionsQueryDto,
  ): Promise<ListExtensionsResponseDto> {
    return this.service.listMyExtensions(actor, query);
  }

  @Roles('standard', 'landlord', 'staff', 'moderator', 'admin')
  @Get('extensions/:requestId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Get single extension request (scoped to tenant, property landlord, assigned staff, moderator, or admin)',
  })
  @ApiParam({ name: 'requestId', description: 'Extension request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ExtensionRequestResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Caller does not have access to this extension request',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Extension request not found',
  })
  async getExtensionById(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
  ): Promise<ExtensionRequestResponseDto> {
    return this.service.getExtensionById(actor, params.requestId);
  }

  @Roles('standard')
  @Post('extensions/:requestId/withdraw')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Withdraw own pending or landlord-approved extension request (cancels linked assignment if any)',
  })
  @ApiParam({ name: 'requestId', description: 'Extension request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ExtensionRequestResponseDto,
  })
  async withdrawExtension(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: ExtensionDecisionNoteDto,
  ): Promise<ExtensionRequestResponseDto> {
    return this.service.withdrawExtension(actor, params.requestId, dto);
  }

  // =========================================================
  // Landlord Decision Endpoints
  // =========================================================

  @Roles('landlord')
  @Get('landlord/extensions')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List incoming lease extension requests on landlord properties',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListExtensionsResponseDto,
  })
  async listLandlordExtensions(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListLandlordExtensionsQueryDto,
  ): Promise<ListExtensionsResponseDto> {
    return this.service.listLandlordExtensions(actor, query);
  }

  @Roles('landlord')
  @Post('landlord/extensions/:requestId/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Landlord approves pending extension request (pending -> landlord_approved)',
  })
  @ApiParam({ name: 'requestId', description: 'Extension request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ExtensionRequestResponseDto,
  })
  async landlordApprove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: ExtensionDecisionNoteDto,
  ): Promise<ExtensionRequestResponseDto> {
    return this.service.landlordApprove(actor, params.requestId, dto);
  }

  @Roles('landlord')
  @Post('landlord/extensions/:requestId/refuse')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Landlord refuses pending extension request (pending -> refused) and logs extension_refused',
  })
  @ApiParam({ name: 'requestId', description: 'Extension request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ExtensionRequestResponseDto,
  })
  async landlordRefuse(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: ExtensionDecisionNoteDto,
  ): Promise<ExtensionRequestResponseDto> {
    return this.service.landlordRefuse(actor, params.requestId, dto);
  }

  // =========================================================
  // Moderation Queue & Assignment Endpoints
  // =========================================================

  @Roles('moderator', 'admin')
  @Get('moderation/extensions')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List lease extension moderation queue (keyset paginated)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListExtensionsResponseDto,
  })
  async listModerationExtensions(
    @Query() query: ListModerationExtensionsQueryDto,
  ): Promise<ListExtensionsResponseDto> {
    return this.service.listModerationExtensions(query);
  }

  @Roles('moderator', 'admin')
  @Post('moderation/extensions/:requestId/assign')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Dispatch active office staff (concern_code = extension) for a landlord-approved extension request',
  })
  @ApiParam({ name: 'requestId', description: 'Extension request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ExtensionRequestResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'Extension request is not landlord_approved or already assigned',
  })
  async assignExtension(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: AssignExtensionDto,
  ): Promise<ExtensionRequestResponseDto> {
    return this.service.assignExtension(actor, params.requestId, dto);
  }

  // =========================================================
  // Staff Queue & Final Decision Endpoints
  // =========================================================

  @Roles('staff')
  @Get('staff/extensions')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List lease extension requests assigned to calling office staff',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListExtensionsResponseDto,
  })
  async listStaffExtensions(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListStaffExtensionsQueryDto,
  ): Promise<ListExtensionsResponseDto> {
    return this.service.listStaffExtensions(actor, query);
  }

  @Roles('staff', 'moderator', 'admin')
  @Post('staff/extensions/:requestId/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Final approval (landlord_approved -> approved): atomically updates contract planned_end, logs extension_approved, and completes assignment',
  })
  @ApiParam({ name: 'requestId', description: 'Extension request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ExtensionRequestResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'Listing unavailable for extended window or extension request not landlord_approved',
  })
  async staffApprove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: ExtensionDecisionNoteDto,
  ): Promise<ExtensionRequestResponseDto> {
    return this.service.staffApprove(actor, params.requestId, dto);
  }

  @Roles('staff', 'moderator', 'admin')
  @Post('staff/extensions/:requestId/refuse')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Final refusal (landlord_approved -> refused), logs extension_refused, and closes linked assignment',
  })
  @ApiParam({ name: 'requestId', description: 'Extension request ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ExtensionRequestResponseDto,
  })
  async staffRefuse(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: RequestIdParamDto,
    @Body() dto: ExtensionDecisionNoteDto,
  ): Promise<ExtensionRequestResponseDto> {
    return this.service.staffRefuse(actor, params.requestId, dto);
  }
}
