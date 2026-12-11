import { PassThrough } from 'node:stream';
import {
  v2 as cloudinary,
  type UploadApiErrorResponse,
  type UploadApiOptions,
  type UploadApiResponse,
  type UploadResponseCallback,
  type UploadStream,
} from 'cloudinary';
import type { Logger } from 'nestjs-pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigurationService } from '../configuration/configuration.service.js';
import { DomainError } from '../../shared/errors/index.js';
import type { MulterUploadedFile } from './cloudinary.types.js';
import { CloudinaryService } from './cloudinary.service.js';

const VALID_JPEG_HEADER = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);
const VALID_PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_WEBP_HEADER = Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'latin1');
const VALID_AVIF_HEADER = Buffer.from(
  '\x00\x00\x00\x18ftypavif\x00\x00\x00\x00avif',
  'latin1',
);
const VALID_GIF_HEADER = Buffer.from(
  'GIF89a\x01\x00\x01\x00\x00\x00',
  'latin1',
);

describe('CloudinaryService', () => {
  const mockLogger = {
    log: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  } as unknown as Logger;

  function createService(
    overrides: Partial<{
      cloudinaryCloudName: string | undefined;
      cloudinaryApiKey: string | undefined;
      cloudinaryApiSecret: string | undefined;
      cloudinaryBaseFolder: string;
      uploadMaxFileSizeBytes: number;
    }> = {},
  ): CloudinaryService {
    const config = {
      cloudinaryCloudName:
        'cloudinaryCloudName' in overrides
          ? overrides.cloudinaryCloudName
          : 'demo-cloud',
      cloudinaryApiKey:
        'cloudinaryApiKey' in overrides
          ? overrides.cloudinaryApiKey
          : '123456789012345',
      cloudinaryApiSecret:
        'cloudinaryApiSecret' in overrides
          ? overrides.cloudinaryApiSecret
          : 'super-secret-api-key',
      cloudinaryBaseFolder: overrides.cloudinaryBaseFolder ?? 'nuzulna',
      uploadMaxFileSizeBytes:
        overrides.uploadMaxFileSizeBytes ?? 5 * 1024 * 1024,
    } as unknown as ConfigurationService;

    return new CloudinaryService(config, mockLogger);
  }

  function makeFile(
    overrides: Partial<MulterUploadedFile> = {},
  ): MulterUploadedFile {
    const buffer = overrides.buffer ?? VALID_JPEG_HEADER;
    return {
      fieldname: overrides.fieldname ?? 'file',
      originalname: overrides.originalname ?? 'photo.jpg',
      encoding: overrides.encoding ?? '7bit',
      mimetype: overrides.mimetype ?? 'image/jpeg',
      size: overrides.size ?? buffer.length,
      buffer,
    };
  }

  function mockUploadStream(
    outcomes: Array<{
      error?: { http_code?: number; message: string };
      result?: Partial<UploadApiResponse>;
    }>,
  ): {
    recordedOptions: UploadApiOptions[];
    spy: ReturnType<typeof vi.spyOn>;
  } {
    let callIndex = 0;
    const recordedOptions: UploadApiOptions[] = [];
    const spy = vi
      .spyOn(cloudinary.uploader, 'upload_stream')
      .mockImplementation(((
        optionsOrCallback?: UploadApiOptions | UploadResponseCallback,
        maybeCallback?: UploadResponseCallback,
      ): UploadStream => {
        const callback =
          typeof optionsOrCallback === 'function'
            ? optionsOrCallback
            : maybeCallback;
        if (optionsOrCallback && typeof optionsOrCallback !== 'function') {
          recordedOptions.push(optionsOrCallback);
        }

        const outcome = outcomes[callIndex++] ?? {};
        const stream = new PassThrough();
        stream.on('finish', () => {
          if (outcome.error) {
            callback?.(
              {
                name: 'Error',
                http_code: outcome.error.http_code ?? 500,
                message: outcome.error.message,
              } satisfies UploadApiErrorResponse,
              undefined,
            );
            return;
          }
          callback?.(undefined, {
            public_id: 'nuzulna/apartments/42/apt_1',
            secure_url:
              'https://res.cloudinary.com/demo-cloud/image/upload/v1/nuzulna/apartments/42/apt_1.webp',
            width: 1024,
            height: 768,
            format: 'webp',
            bytes: 32000,
            ...outcome.result,
          } as UploadApiResponse);
        });
        return stream as unknown as UploadStream;
      }) as typeof cloudinary.uploader.upload_stream);

    return { recordedOptions, spy };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws CLOUDINARY_NOT_CONFIGURED when credentials are missing', async () => {
    const service = createService({
      cloudinaryCloudName: undefined,
      cloudinaryApiKey: undefined,
      cloudinaryApiSecret: undefined,
    });

    await expect(
      service.uploadImage(makeFile(), { folder: 'avatars' }),
    ).rejects.toMatchObject({
      code: 'CLOUDINARY_NOT_CONFIGURED',
      category: 'INTERNAL',
    });

    await expect(
      service.deleteImage({ publicId: 'nuzulna/uploads/img_1' }),
    ).rejects.toMatchObject({
      code: 'CLOUDINARY_NOT_CONFIGURED',
      category: 'INTERNAL',
    });
  });

  it('validates file presence, size, MIME type, image header format, and folder before uploading', async () => {
    const service = createService({ uploadMaxFileSizeBytes: 30 });

    await expect(
      service.uploadImage(undefined, { folder: 'avatars' }),
    ).rejects.toMatchObject({
      code: 'FILE_REQUIRED',
      category: 'VALIDATION',
    });

    await expect(
      service.uploadImage(makeFile({ buffer: Buffer.alloc(31) }), {
        folder: 'avatars',
      }),
    ).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
      category: 'VALIDATION',
    });

    await expect(
      service.uploadImage(
        makeFile({
          buffer: VALID_JPEG_HEADER,
          mimetype: 'application/pdf',
        }),
        {
          folder: 'avatars',
        },
      ),
    ).rejects.toMatchObject({
      code: 'INVALID_IMAGE_MIME_TYPE',
      category: 'VALIDATION',
    });

    await expect(
      service.uploadImage(
        makeFile({
          buffer: VALID_GIF_HEADER,
          mimetype: 'image/jpeg',
        }),
        {
          folder: 'avatars',
        },
      ),
    ).rejects.toMatchObject({
      code: 'INVALID_IMAGE_FORMAT',
      category: 'VALIDATION',
    });

    await expect(
      service.uploadImage(
        makeFile({
          buffer: VALID_JPEG_HEADER,
          mimetype: 'image/jpeg',
        }),
        {
          folder: 'avatars',
          allowedFormats: ['png'],
        },
      ),
    ).rejects.toMatchObject({
      code: 'INVALID_IMAGE_FORMAT',
      category: 'VALIDATION',
    });

    await expect(
      service.uploadImage(makeFile({ buffer: VALID_JPEG_HEADER }), {
        folder: '../escape',
      }),
    ).rejects.toThrow(DomainError);
  });

  it('streams Multer buffer to Cloudinary with WebP conversion and omits allowed_formats', async () => {
    const service = createService();
    const { recordedOptions, spy } = mockUploadStream([{}, {}, {}, {}]);

    const uploaded = await service.uploadImage(makeFile(), {
      folder: 'apartments/42',
      publicIdPrefix: 'apt',
    });

    expect(spy).toHaveBeenCalledTimes(1);
    const uploadOptions = recordedOptions[0];
    expect(uploadOptions).toMatchObject({
      folder: 'nuzulna/apartments/42',
      resource_type: 'image',
      type: 'upload',
      format: 'webp',
      overwrite: false,
    });
    expect(uploadOptions?.allowed_formats).toBeUndefined();
    expect(uploadOptions?.public_id).toMatch(/^apt_[a-f0-9]{32}$/);

    expect(uploaded).toEqual({
      public_id: 'nuzulna/apartments/42/apt_1',
      url: 'https://res.cloudinary.com/demo-cloud/image/upload/v1/nuzulna/apartments/42/apt_1.webp',
      width: 1024,
      height: 768,
      format: 'webp',
      bytes: 32000,
    });

    await service.uploadImage(
      makeFile({ buffer: VALID_PNG_HEADER, mimetype: 'image/png' }),
      { folder: 'apartments/42' },
    );
    await service.uploadImage(
      makeFile({ buffer: VALID_WEBP_HEADER, mimetype: 'image/webp' }),
      { folder: 'apartments/42' },
    );
    await service.uploadImage(
      makeFile({ buffer: VALID_AVIF_HEADER, mimetype: 'image/avif' }),
      { folder: 'apartments/42' },
    );
    expect(spy).toHaveBeenCalledTimes(4);
  });

  it('uploads multiple images and rolls back partial batch if one fails', async () => {
    const service = createService();

    mockUploadStream([
      { result: { public_id: 'nuzulna/apartments/42/apt_a' } },
      { result: { public_id: 'nuzulna/apartments/42/apt_b' } },
    ]);

    const batch = await service.uploadImages([makeFile(), makeFile()], {
      folder: 'apartments/42',
      publicIdPrefix: 'apt',
    });
    expect(batch).toHaveLength(2);
    expect(batch[0]?.public_id).toBe('nuzulna/apartments/42/apt_a');
    expect(batch[1]?.public_id).toBe('nuzulna/apartments/42/apt_b');

    vi.restoreAllMocks();
    mockUploadStream([
      { result: { public_id: 'nuzulna/apartments/42/apt_ok' } },
      { error: { http_code: 429, message: 'Rate limited' } },
    ]);
    const deleteResourcesSpy = vi
      .spyOn(cloudinary.api, 'delete_resources')
      .mockResolvedValueOnce({
        deleted: { 'nuzulna/apartments/42/apt_ok': 'deleted' },
      });

    await expect(
      service.uploadImages([makeFile(), makeFile()], {
        folder: 'apartments/42',
      }),
    ).rejects.toMatchObject({
      code: 'CLOUDINARY_RATE_LIMITED',
      category: 'INTERNAL',
    });

    expect(deleteResourcesSpy).toHaveBeenCalledWith(
      ['nuzulna/apartments/42/apt_ok'],
      {
        resource_type: 'image',
        type: 'upload',
        invalidate: true,
      },
    );
  });

  it('deletes single and batched images and maps Cloudinary HTTP errors cleanly', async () => {
    const service = createService();
    const destroySpy = vi
      .spyOn(cloudinary.uploader, 'destroy')
      .mockResolvedValueOnce({ result: 'ok' })
      .mockResolvedValueOnce({ result: 'not found' })
      .mockRejectedValueOnce({ http_code: 401, message: 'Invalid signature' })
      .mockRejectedValueOnce({ http_code: 400, message: 'Bad request' });

    await expect(
      service.deleteImage({ publicId: 'nuzulna/apartments/42/apt_1' }),
    ).resolves.toEqual({
      public_id: 'nuzulna/apartments/42/apt_1',
      deleted: true,
      result: 'ok',
    });

    expect(destroySpy).toHaveBeenCalledWith('nuzulna/apartments/42/apt_1', {
      resource_type: 'image',
      type: 'upload',
      invalidate: true,
    });

    await expect(
      service.deleteImage({
        publicId: 'nuzulna/apartments/42/missing',
        invalidate: false,
      }),
    ).resolves.toEqual({
      public_id: 'nuzulna/apartments/42/missing',
      deleted: false,
      result: 'not found',
    });

    await expect(
      service.deleteImage({ publicId: 'nuzulna/apartments/42/auth_err' }),
    ).rejects.toMatchObject({
      code: 'CLOUDINARY_AUTH_FAILED',
      category: 'INTERNAL',
    });

    await expect(
      service.deleteImage({ publicId: 'nuzulna/apartments/42/bad_req' }),
    ).rejects.toMatchObject({
      code: 'CLOUDINARY_INVALID_REQUEST',
      category: 'VALIDATION',
    });

    const deleteResourcesSpy = vi
      .spyOn(cloudinary.api, 'delete_resources')
      .mockResolvedValueOnce({
        deleted: {
          'nuzulna/apartments/42/a': 'deleted',
          'nuzulna/apartments/42/b': 'not_found',
        },
      });

    await expect(
      service.deleteImages([
        'nuzulna/apartments/42/a',
        'nuzulna/apartments/42/b',
      ]),
    ).resolves.toEqual({
      items: [
        {
          public_id: 'nuzulna/apartments/42/a',
          deleted: true,
          result: 'deleted',
        },
        {
          public_id: 'nuzulna/apartments/42/b',
          deleted: false,
          result: 'not_found',
        },
      ],
    });
    expect(deleteResourcesSpy).toHaveBeenCalledWith(
      ['nuzulna/apartments/42/a', 'nuzulna/apartments/42/b'],
      {
        resource_type: 'image',
        type: 'upload',
        invalidate: true,
      },
    );

    await expect(service.deleteImages([])).rejects.toMatchObject({
      code: 'EMPTY_MEDIA_PUBLIC_IDS',
      category: 'VALIDATION',
    });
  });
});
