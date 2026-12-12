import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { PostsRepository } from '../src/modules/discovery/internal/posts/posts.repository.js';
import { UsersRepository } from '../src/modules/identity/internal/users/users.repository.js';
import { configureHttp } from '../src/platform/http/configure-http.js';

describe('Discovery Posts (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;

  const createPostMock = vi.fn();
  const findPostByIdMock = vi.fn();
  const findPostAccessInfoMock = vi.fn();
  const findOpenPostsKeysetMock = vi.fn();
  const findMyPostsKeysetMock = vi.fn();
  const updatePostMock = vi.fn();
  const updatePostStatusMock = vi.fn();
  const deletePostMock = vi.fn();
  const findPublicUserSummariesMock = vi.fn();

  const ts = new Date('2026-12-12T10:00:00.000Z');
  const samplePost = {
    id: 15n,
    author_user_id: 42n,
    title: 'Private room in Dokki',
    city: 'Giza',
    neighborhood: 'Dokki',
    desired_rental_mode: 'rooms' as const,
    budget_min: new Prisma.Decimal('3000.00'),
    budget_max: new Prisma.Decimal('5000.00'),
    desired_start: new Date('2027-01-01T00:00:00.000Z'),
    desired_end: new Date('2027-06-01T00:00:00.000Z'),
    body: 'Quiet engineering student',
    status: 'open' as const,
    expires_at: null,
    created_at: ts,
    updated_at: ts,
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PostsRepository)
      .useValue({
        createPost: createPostMock,
        findPostById: findPostByIdMock,
        findPostAccessInfo: findPostAccessInfoMock,
        findOpenPostsKeyset: findOpenPostsKeysetMock,
        findMyPostsKeyset: findMyPostsKeysetMock,
        updatePost: updatePostMock,
        updatePostStatus: updatePostStatusMock,
        deletePost: deletePostMock,
      })
      .overrideProvider(UsersRepository)
      .useValue({
        findPublicUserSummaries: findPublicUserSummariesMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  async function signToken(userId: string, role: string): Promise<string> {
    return jwtService.signAsync({
      sub: userId,
      user_id: userId,
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: [role],
    });
  }

  it('enforces auth, roles, and Zod validation on /api/v1/discovery/posts', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/discovery/posts')
      .expect(401);

    const landlordToken = await signToken('10', 'landlord');
    await request(app.getHttpServer())
      .post('/api/v1/discovery/posts')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({
        title: 'Room',
        city: 'Cairo',
        desired_rental_mode: 'rooms',
        budget_max: 4000,
        desired_start: '2027-01-01T00:00:00.000Z',
      })
      .expect(403);

    const standardToken = await signToken('42', 'standard');
    const badRes = await request(app.getHttpServer())
      .post('/api/v1/discovery/posts')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        title: 'Room',
        city: 'Cairo',
        desired_rental_mode: 'rooms',
        budget_min: 7000,
        budget_max: 4000,
        desired_start: '2027-01-01T00:00:00.000Z',
      })
      .expect(400);
    expect(badRes.body.errorCode).toBe('VALIDATION_ERROR');
  });

  it('supports create, open-post search for landlords/users, /me routing before /:postId, updates, status transitions, and delete', async () => {
    const standardToken = await signToken('42', 'standard');
    const landlordToken = await signToken('10', 'landlord');

    findPublicUserSummariesMock.mockResolvedValue([
      {
        user_id: 42n,
        user_name: 'nour42',
        profiles: {
          display_name: 'Nour',
          profile_picture_url: null,
          rating_value: new Prisma.Decimal('4.80'),
        },
      },
    ]);

    createPostMock.mockResolvedValueOnce(samplePost);
    const createdRes = await request(app.getHttpServer())
      .post('/api/v1/discovery/posts')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        title: 'Private room in Dokki',
        city: 'Giza',
        neighborhood: 'Dokki',
        desired_rental_mode: 'rooms',
        budget_min: 3000,
        budget_max: 5000,
        desired_start: '2027-01-01T00:00:00.000Z',
        desired_end: '2027-06-01T00:00:00.000Z',
        body: 'Quiet engineering student',
      })
      .expect(201);
    expect(createdRes.body).toMatchObject({
      post_id: '15',
      status: 'open',
      author: { user_id: '42', display_name: 'Nour', rating_value: 4.8 },
    });

    findOpenPostsKeysetMock.mockResolvedValueOnce({
      items: [samplePost],
      nextCursor: null,
    });
    const searchRes = await request(app.getHttpServer())
      .get('/api/v1/discovery/posts?city=Giza&desired_rental_mode=rooms')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);
    expect(searchRes.body.items).toHaveLength(1);
    expect(searchRes.body.items[0].post_id).toBe('15');

    findMyPostsKeysetMock.mockResolvedValueOnce({
      items: [samplePost],
      nextCursor: null,
    });
    const myRes = await request(app.getHttpServer())
      .get('/api/v1/discovery/posts/me?status=open')
      .set('Authorization', `Bearer ${standardToken}`)
      .expect(200);
    expect(myRes.body.items).toHaveLength(1);

    findPostByIdMock.mockResolvedValueOnce(samplePost);
    await request(app.getHttpServer())
      .get('/api/v1/discovery/posts/15')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);

    findPostAccessInfoMock.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'open',
      budget_min: samplePost.budget_min,
      budget_max: samplePost.budget_max,
      desired_start: samplePost.desired_start,
      desired_end: samplePost.desired_end,
    });
    updatePostMock.mockResolvedValueOnce({
      ...samplePost,
      body: 'Updated post body',
    });
    const updatedRes = await request(app.getHttpServer())
      .patch('/api/v1/discovery/posts/15')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({ body: 'Updated post body' })
      .expect(200);
    expect(updatedRes.body.body).toBe('Updated post body');

    findPostAccessInfoMock.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'open',
      budget_min: samplePost.budget_min,
      budget_max: samplePost.budget_max,
      desired_start: samplePost.desired_start,
      desired_end: samplePost.desired_end,
    });
    updatePostStatusMock.mockResolvedValueOnce({
      ...samplePost,
      status: 'fulfilled',
    });
    const statusRes = await request(app.getHttpServer())
      .patch('/api/v1/discovery/posts/15/status')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({ status: 'fulfilled' })
      .expect(200);
    expect(statusRes.body.status).toBe('fulfilled');

    findPostAccessInfoMock.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'fulfilled',
      budget_min: samplePost.budget_min,
      budget_max: samplePost.budget_max,
      desired_start: samplePost.desired_start,
      desired_end: samplePost.desired_end,
    });
    await request(app.getHttpServer())
      .delete('/api/v1/discovery/posts/15')
      .set('Authorization', `Bearer ${standardToken}`)
      .expect(204);
  });
});
