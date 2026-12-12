import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type {
  CreatePostDto,
  ListMyPostsQueryDto,
  ListOpenPostsQueryDto,
  UpdatePostDto,
  UpdatePostStatusDto,
} from '../dto/posts.dto.js';
import { PostsController } from '../posts.controller.js';
import type { PostsService } from '../posts.service.js';

const USER: AuthenticatedUser = {
  userId: '42',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'standard',
  roles: ['standard'],
};

describe('PostsController', () => {
  it('delegates all post CRUD, status, and search endpoints to PostsService', async () => {
    const serviceMock = {
      createPost: vi.fn(),
      listOpenPosts: vi.fn(),
      listMyPosts: vi.fn(),
      getMyPostById: vi.fn(),
      getPublicPostById: vi.fn(),
      updatePost: vi.fn(),
      updatePostStatus: vi.fn(),
      deletePost: vi.fn(),
    };
    const controller = new PostsController(
      serviceMock as unknown as PostsService,
    );

    const createDto = {
      title: 'Room in Dokki',
      city: 'Giza',
      desired_rental_mode: 'rooms',
      budget_max: 5000,
      desired_start: '2027-01-01T00:00:00.000Z',
    } as CreatePostDto;
    const openQuery = { city: 'Giza', limit: 20 } as ListOpenPostsQueryDto;
    const myQuery = { status: 'open', limit: 20 } as ListMyPostsQueryDto;
    const updateDto = { body: 'Updated' } as UpdatePostDto;
    const statusDto = { status: 'fulfilled' } as UpdatePostStatusDto;

    await controller.createPost(USER, createDto);
    await controller.listOpenPosts(openQuery);
    await controller.listMyPosts(USER, myQuery);
    await controller.getMyPostById(USER, { postId: '15' });
    await controller.getPublicPostById({ postId: '15' });
    await controller.updatePost(USER, { postId: '15' }, updateDto);
    await controller.updatePostStatus(USER, { postId: '15' }, statusDto);
    await controller.deletePost(USER, { postId: '15' });

    expect(serviceMock.createPost).toHaveBeenCalledWith(USER, createDto);
    expect(serviceMock.listOpenPosts).toHaveBeenCalledWith(openQuery);
    expect(serviceMock.listMyPosts).toHaveBeenCalledWith(USER, myQuery);
    expect(serviceMock.getMyPostById).toHaveBeenCalledWith(USER, '15');
    expect(serviceMock.getPublicPostById).toHaveBeenCalledWith('15');
    expect(serviceMock.updatePost).toHaveBeenCalledWith(USER, '15', updateDto);
    expect(serviceMock.updatePostStatus).toHaveBeenCalledWith(
      USER,
      '15',
      statusDto,
    );
    expect(serviceMock.deletePost).toHaveBeenCalledWith(USER, '15');
  });
});
