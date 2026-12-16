import { describe, expect, it } from 'vitest';
import {
  CreatePostSchema,
  ListMyPostsQuerySchema,
  ListOpenPostsQuerySchema,
  ListPostsResponseSchema,
  PostIdParamSchema,
  UpdatePostSchema,
  UpdatePostStatusSchema,
} from './posts.dto.js';

describe('Posts DTO schemas', () => {
  it('validates PostIdParamSchema', () => {
    expect(PostIdParamSchema.safeParse({ postId: ' 12 ' })).toMatchObject({
      success: true,
      data: { postId: '12' },
    });
    expect(PostIdParamSchema.safeParse({ postId: '0' }).success).toBe(false);
    expect(PostIdParamSchema.safeParse({ postId: 'abc' }).success).toBe(false);
  });

  it('validates CreatePostSchema budget and date window refinements', () => {
    const valid = CreatePostSchema.safeParse({
      title: ' Looking for room near Cairo University ',
      city: ' Giza ',
      neighborhood: ' Dokki ',
      desired_rental_mode: 'rooms',
      budget_min: 3000,
      budget_max: 5000,
      desired_start: '2026-12-20T00:00:00.000Z',
      desired_end: '2027-06-20T00:00:00.000Z',
      body: 'Quiet engineering student, non-smoker.',
    });
    expect(valid).toMatchObject({
      success: true,
      data: {
        title: 'Looking for room near Cairo University',
        city: 'Giza',
        neighborhood: 'Dokki',
      },
    });

    expect(
      CreatePostSchema.safeParse({
        title: 'Room',
        city: 'Cairo',
        desired_rental_mode: 'rooms',
        budget_min: 6000,
        budget_max: 4000,
        desired_start: '2026-12-20T00:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      CreatePostSchema.safeParse({
        title: 'Room',
        city: 'Cairo',
        desired_rental_mode: 'rooms',
        budget_max: 4000,
        desired_start: '2026-12-20T00:00:00.000Z',
        desired_end: '2026-12-20T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('enforces strict non-empty updates and status enums', () => {
    expect(UpdatePostSchema.safeParse({}).success).toBe(false);
    expect(UpdatePostSchema.safeParse({ status: 'fulfilled' }).success).toBe(
      false,
    );
    expect(
      UpdatePostSchema.safeParse({
        budget_min: null,
        body: 'Updated note',
      }),
    ).toMatchObject({
      success: true,
      data: { budget_min: null, body: 'Updated note' },
    });

    expect(
      UpdatePostStatusSchema.safeParse({ status: 'fulfilled' }).success,
    ).toBe(true);
    expect(
      UpdatePostStatusSchema.safeParse({ status: 'expired' }).success,
    ).toBe(true);
    expect(UpdatePostStatusSchema.safeParse({ status: 'paused' }).success).toBe(
      false,
    );
  });

  it('validates open and my post query filters, cursors, and response DTO shape', () => {
    expect(ListOpenPostsQuerySchema.safeParse({})).toMatchObject({
      success: true,
      data: { limit: 20 },
    });

    expect(
      ListOpenPostsQuerySchema.safeParse({
        min_budget: '6000',
        max_budget: '3000',
      }).success,
    ).toBe(false);

    expect(
      ListOpenPostsQuerySchema.safeParse({
        after_created_at: '2026-12-10T00:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      ListMyPostsQuerySchema.safeParse({
        status: 'open',
        after_created_at: '2026-12-10T00:00:00.000Z',
        after_id: '5',
        limit: '10',
      }),
    ).toMatchObject({
      success: true,
      data: {
        status: 'open',
        after_created_at: '2026-12-10T00:00:00.000Z',
        after_id: '5',
        limit: 10,
      },
    });

    expect(
      ListPostsResponseSchema.safeParse({
        items: [
          {
            post_id: '15',
            author_user_id: '42',
            title: 'Room in Dokki',
            city: 'Giza',
            neighborhood: 'Dokki',
            desired_rental_mode: 'rooms',
            budget_min: 3000,
            budget_max: 5000,
            desired_start: '2026-12-20T00:00:00.000Z',
            desired_end: null,
            body: 'Clean and quiet',
            status: 'open',
            expires_at: null,
            created_at: '2026-12-12T10:00:00.000Z',
            updated_at: '2026-12-12T10:00:00.000Z',
            author: {
              user_id: '42',
              display_name: 'Nour',
              profile_picture_url: null,
              rating_value: 4.8,
            },
          },
        ],
        next_cursor: null,
        has_more: false,
      }).success,
    ).toBe(true);
  });
});
