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
  Public,
  Roles,
} from '../../../identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import {
  CreatePostDto,
  ListMyPostsQueryDto,
  ListOpenPostsQueryDto,
  ListPostsResponseDto,
  PostIdParamDto,
  PostResponseDto,
  UpdatePostDto,
  UpdatePostStatusDto,
} from './dto/posts.dto.js';
import { PostsService } from './posts.service.js';

/** Customer housing-wanted posts routes: create, search, and manage personal posts. */
@ApiTags('Discovery - Posts')
@Controller()
export class PostsController {
  constructor(
    @Inject(PostsService)
    private readonly service: PostsService,
  ) {}

  @Roles('standard', 'student')
  @Post('discovery/posts')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Create a housing-wanted post' })
  @ApiResponse({ status: HttpStatus.CREATED, type: PostResponseDto })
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
    description: 'Standard or student role required',
  })
  async createPost(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePostDto,
  ): Promise<PostResponseDto> {
    return this.service.createPost(user, dto);
  }

  @Public()
  @Get('discovery/posts')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Search open housing-wanted posts (public)',
  })
  @ApiResponse({ status: HttpStatus.OK, type: ListPostsResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid query parameters',
  })
  async listOpenPosts(
    @Query() query: ListOpenPostsQueryDto,
  ): Promise<ListPostsResponseDto> {
    return this.service.listOpenPosts(query);
  }

  @Roles('standard', 'student')
  @Get('discovery/posts/me')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: "List the authenticated user's housing-wanted posts",
  })
  @ApiResponse({ status: HttpStatus.OK, type: ListPostsResponseDto })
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
    description: 'Standard or student role required',
  })
  async listMyPosts(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListMyPostsQueryDto,
  ): Promise<ListPostsResponseDto> {
    return this.service.listMyPosts(user, query);
  }

  @Roles('standard', 'student')
  @Get('discovery/posts/me/:postId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      "Get details for one of the authenticated user's own housing-wanted posts across any status",
  })
  @ApiParam({ name: 'postId', description: 'Housing-wanted post ID' })
  @ApiResponse({ status: HttpStatus.OK, type: PostResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid postId format',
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
  async getMyPostById(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: PostIdParamDto,
  ): Promise<PostResponseDto> {
    return this.service.getMyPostById(user, params.postId);
  }

  @Public()
  @Get('discovery/posts/:postId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get public details for an open housing-wanted post',
  })
  @ApiParam({ name: 'postId', description: 'Housing-wanted post ID' })
  @ApiResponse({ status: HttpStatus.OK, type: PostResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid postId format',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Open housing-wanted post not found',
  })
  async getPublicPostById(
    @Param() params: PostIdParamDto,
  ): Promise<PostResponseDto> {
    return this.service.getPublicPostById(params.postId);
  }

  @Roles('standard', 'student')
  @Patch('discovery/posts/:postId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Update own open housing-wanted post' })
  @ApiParam({ name: 'postId', description: 'Housing-wanted post ID' })
  @ApiResponse({ status: HttpStatus.OK, type: PostResponseDto })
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
    description: 'Post owner access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Housing-wanted post not found',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Only open posts can be updated',
  })
  async updatePost(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: PostIdParamDto,
    @Body() dto: UpdatePostDto,
  ): Promise<PostResponseDto> {
    return this.service.updatePost(user, params.postId, dto);
  }

  @Roles('standard', 'student')
  @Patch('discovery/posts/:postId/status')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Transition own housing-wanted post status (open, fulfilled, expired)',
  })
  @ApiParam({ name: 'postId', description: 'Housing-wanted post ID' })
  @ApiResponse({ status: HttpStatus.OK, type: PostResponseDto })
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
    description: 'Post owner access required',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Housing-wanted post not found',
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Invalid status transition or post is already fulfilled',
  })
  async updatePostStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: PostIdParamDto,
    @Body() dto: UpdatePostStatusDto,
  ): Promise<PostResponseDto> {
    return this.service.updatePostStatus(user, params.postId, dto);
  }

  @Roles('standard', 'student')
  @Delete('discovery/posts/:postId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Delete own housing-wanted post' })
  @ApiParam({ name: 'postId', description: 'Housing-wanted post ID' })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Housing-wanted post deleted',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid postId format',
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
  async deletePost(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: PostIdParamDto,
  ): Promise<void> {
    await this.service.deletePost(user, params.postId);
  }
}
