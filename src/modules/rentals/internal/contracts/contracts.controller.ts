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
  Public,
  Roles,
} from '../../../identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import { ContractsService } from './contracts.service.js';
import {
  CancelContractDto,
  CheckAvailabilityQueryDto,
  CompleteContractDto,
  ContractDetailResponseDto,
  ContractIdParamDto,
  ListingAvailabilityResponseDto,
  ListingIdParamDto,
  ListContractEventsQueryDto,
  ListContractEventsResponseDto,
  ListContractsQueryDto,
  ListContractsResponseDto,
  ListMyContractsQueryDto,
} from './dto/contracts.dto.js';

@ApiTags('Rentals - Contracts')
@Controller('rentals')
export class ContractsController {
  constructor(
    @Inject(ContractsService)
    private readonly service: ContractsService,
  ) {}

  // =========================================================
  // Public Availability Check
  // =========================================================

  @Public()
  @Get('listings/:listingId/availability')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Check whether a listing is available for a requested half-open [start, end) window',
  })
  @ApiParam({ name: 'listingId', description: 'Target listing ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListingAvailabilityResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid listingId or start/end interval',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Listing not found',
  })
  async checkListingAvailability(
    @Param() params: ListingIdParamDto,
    @Query() query: CheckAvailabilityQueryDto,
  ): Promise<ListingAvailabilityResponseDto> {
    return this.service.checkListingAvailability(params.listingId, query);
  }

  // =========================================================
  // Contracts Read & Operational Feeds
  // =========================================================

  @Roles('standard', 'landlord')
  @Get('contracts/me')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'List contracts where the caller is the tenant or property landlord (keyset paginated)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListContractsResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  async listMyContracts(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListMyContractsQueryDto,
  ): Promise<ListContractsResponseDto> {
    return this.service.listMyContracts(actor, query);
  }

  @Roles('staff', 'moderator', 'admin')
  @Get('contracts')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'List contracts operationally with filters (keyset paginated)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListContractsResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Staff, moderator, or admin role required',
  })
  async listContracts(
    @Query() query: ListContractsQueryDto,
  ): Promise<ListContractsResponseDto> {
    return this.service.listContracts(query);
  }

  @Roles('standard', 'landlord', 'staff', 'moderator', 'admin')
  @Get('contracts/:contractId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Get single contract details (scoped by ownership for tenant/landlord)',
  })
  @ApiParam({ name: 'contractId', description: 'Contract ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ContractDetailResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Caller does not have access to this contract',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Contract not found',
  })
  async getContractById(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ContractIdParamDto,
  ): Promise<ContractDetailResponseDto> {
    return this.service.getContractById(actor, params.contractId);
  }

  @Roles('standard', 'landlord', 'staff', 'moderator', 'admin')
  @Get('contracts/:contractId/events')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'List immutable contract audit events newest first (keyset paginated)',
  })
  @ApiParam({ name: 'contractId', description: 'Contract ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListContractEventsResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Caller does not have access to this contract',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Contract not found',
  })
  async listContractEvents(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ContractIdParamDto,
    @Query() query: ListContractEventsQueryDto,
  ): Promise<ListContractEventsResponseDto> {
    return this.service.listContractEvents(actor, params.contractId, query);
  }

  // =========================================================
  // Contract Lifecycle Mutations
  // =========================================================

  @Roles('staff', 'moderator', 'admin')
  @Post('contracts/:contractId/complete')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Mark an active contract completed and refuse any open extension requests',
  })
  @ApiParam({ name: 'contractId', description: 'Contract ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ContractDetailResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Contract is not in active status',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Contract not found',
  })
  async completeContract(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ContractIdParamDto,
    @Body() dto: CompleteContractDto,
  ): Promise<ContractDetailResponseDto> {
    return this.service.completeContract(actor, params.contractId, dto);
  }

  @Roles('staff', 'moderator', 'admin')
  @Post('contracts/:contractId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Cancel an active contract with a required note and refuse any open extension requests',
  })
  @ApiParam({ name: 'contractId', description: 'Contract ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ContractDetailResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Contract is not in active status',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Contract not found',
  })
  async cancelContract(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ContractIdParamDto,
    @Body() dto: CancelContractDto,
  ): Promise<ContractDetailResponseDto> {
    return this.service.cancelContract(actor, params.contractId, dto);
  }

  @Roles('admin')
  @Delete('contracts/:contractId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Soft-delete a completed or cancelled contract (preserves review FKs)',
  })
  @ApiParam({ name: 'contractId', description: 'Contract ID' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Contract soft-deleted',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Contract is active or already deleted',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Contract not found',
  })
  async deleteContract(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: ContractIdParamDto,
  ): Promise<void> {
    return this.service.deleteContract(actor, params.contractId);
  }
}
