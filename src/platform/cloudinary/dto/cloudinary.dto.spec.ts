import { describe, expect, it } from 'vitest';
import {
  CloudinaryFolderSchema,
  CloudinaryPublicIdSchema,
  DeletedImageResultSchema,
  UploadedImageSchema,
} from './cloudinary.dto.js';

describe('Cloudinary reusable DTO schemas', () => {
  describe('CloudinaryPublicIdSchema', () => {
    it('accepts valid trimmed public_ids and rejects traversal or leading slashes', () => {
      const valid = CloudinaryPublicIdSchema.safeParse(
        '  nuzulna/apartments/42/apt_123  ',
      );
      expect(valid.success).toBe(true);
      if (valid.success) {
        expect(valid.data).toBe('nuzulna/apartments/42/apt_123');
      }

      expect(CloudinaryPublicIdSchema.safeParse('').success).toBe(false);
      expect(CloudinaryPublicIdSchema.safeParse('../secret/key').success).toBe(
        false,
      );
      expect(CloudinaryPublicIdSchema.safeParse('/nuzulna/img_1').success).toBe(
        false,
      );
    });
  });

  describe('CloudinaryFolderSchema', () => {
    it('accepts clean relative folder paths and rejects invalid paths', () => {
      expect(CloudinaryFolderSchema.safeParse('apartments/42').success).toBe(
        true,
      );
      expect(CloudinaryFolderSchema.safeParse('/apartments').success).toBe(
        false,
      );
      expect(CloudinaryFolderSchema.safeParse('apartments/').success).toBe(
        false,
      );
      expect(CloudinaryFolderSchema.safeParse('../apartments').success).toBe(
        false,
      );
    });
  });

  describe('UploadedImageSchema & DeletedImageResultSchema', () => {
    it('validates uploaded image and deleted image response shapes', () => {
      expect(
        UploadedImageSchema.safeParse({
          public_id: 'nuzulna/avatars/user_1',
          url: 'https://res.cloudinary.com/demo/image/upload/v1/nuzulna/avatars/user_1.webp',
          width: 800,
          height: 600,
          format: 'webp',
          bytes: 45210,
        }).success,
      ).toBe(true);

      expect(
        DeletedImageResultSchema.safeParse({
          public_id: 'nuzulna/avatars/user_1',
          deleted: true,
          result: 'ok',
        }).success,
      ).toBe(true);
    });
  });
});
