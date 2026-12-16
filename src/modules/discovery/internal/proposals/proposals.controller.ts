import {
  Body,
  Controller,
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
  Public,
  Roles,
} from '../../../identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import {
  CreateProposalDto,
  ListMyProposalsQueryDto,
  ListPostProposalsQueryDto,
  ListProposalsResponseDto,
  ListPublicPostProposalsQueryDto,
  ProposalIdParamDto,
  ProposalPostIdParamDto,
  ProposalResponseDto,
} from './dto/proposals.dto.js';
import { ProposalsService } from './proposals.service.js';

/** Landlord accommodation proposals routes: submit, browse per post, list own, and withdraw. */
@ApiTags('Discovery - Proposals')
@Controller()
export class ProposalsController {
  constructor(
    @Inject(ProposalsService)
    private readonly service: ProposalsService,
  ) {}

  @Roles('landlord')
  @Post('discovery/proposals')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Submit a landlord proposal for an open housing-wanted post',
  })
  @ApiResponse({ status: HttpStatus.CREATED, type: ProposalResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Landlord role and apartment ownership required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Post or listing not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'An active proposal for this listing already exists on this post',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Post is not open or listing is not published',
  })
  async createProposal(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateProposalDto,
  ): Promise<ProposalResponseDto> {
    return this.service.createProposal(user, dto);
  }

  @Roles('landlord')
  @Get('discovery/proposals/me')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      "List the authenticated landlord's submitted and withdrawn proposals",
  })
  @ApiResponse({ status: HttpStatus.OK, type: ListProposalsResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid query parameters',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Landlord role required',
  })
  async listMyProposals(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListMyProposalsQueryDto,
  ): Promise<ListProposalsResponseDto> {
    return this.service.listMyProposals(user, query);
  }

  @Roles('standard')
  @Get('discovery/posts/me/:postId/proposals')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      "List all proposals (submitted and withdrawn) on an authenticated user's own post",
  })
  @ApiParam({ name: 'postId', description: 'Housing-wanted post ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ListProposalsResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid postId or query parameters',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Post owner access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Housing-wanted post not found',
  })
  async listMyPostProposals(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ProposalPostIdParamDto,
    @Query() query: ListPostProposalsQueryDto,
  ): Promise<ListProposalsResponseDto> {
    return this.service.listMyPostProposals(user, params.postId, query);
  }

  @Public()
  @Get('discovery/posts/:postId/proposals')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'List submitted proposals for an open housing-wanted post with linked listing summaries (public)',
  })
  @ApiParam({ name: 'postId', description: 'Housing-wanted post ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ListProposalsResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid postId or query parameters',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Open housing-wanted post not found',
  })
  async listPublicPostProposals(
    @Param() params: ProposalPostIdParamDto,
    @Query() query: ListPublicPostProposalsQueryDto,
  ): Promise<ListProposalsResponseDto> {
    return this.service.listPublicPostProposals(params.postId, query);
  }

  @Roles('landlord')
  @Patch('discovery/proposals/:proposalId/withdraw')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Withdraw own submitted accommodation proposal' })
  @ApiParam({ name: 'proposalId', description: 'Accommodation proposal ID' })
  @ApiResponse({ status: HttpStatus.OK, type: ProposalResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid proposalId format',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid Bearer token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Proposal owner landlord access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Accommodation proposal not found',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Proposal is already withdrawn',
  })
  async withdrawProposal(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: ProposalIdParamDto,
  ): Promise<ProposalResponseDto> {
    return this.service.withdrawProposal(user, params.proposalId);
  }
}
