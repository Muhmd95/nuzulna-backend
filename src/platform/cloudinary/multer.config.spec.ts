import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../shared/errors/index.js';
import { DEFAULT_MAX_FILE_SIZE_BYTES } from './cloudinary.types.js';
import { createImageMulterOptions } from './multer.config.js';

describe('createImageMulterOptions', () => {
  it('configures default limits and accepts allowed image MIME types', () => {
    const options = createImageMulterOptions({ maxFiles: 8 });
    expect(options.limits).toEqual({
      fileSize: DEFAULT_MAX_FILE_SIZE_BYTES,
      files: 8,
    });

    const cb = vi.fn();
    options.fileFilter?.(
      {},
      {
        fieldname: 'file',
        originalname: 'room.png',
        encoding: '7bit',
        mimetype: 'image/png',
        size: 1024,
        destination: '',
        filename: '',
        path: '',
        buffer: Buffer.alloc(0),
      },
      cb,
    );

    expect(cb).toHaveBeenCalledWith(null, true);
  });

  it('rejects unsupported MIME types with DomainError.validation', () => {
    const options = createImageMulterOptions();
    const cb = vi.fn();

    options.fileFilter?.(
      {},
      {
        fieldname: 'file',
        originalname: 'malware.svg',
        encoding: '7bit',
        mimetype: 'image/svg+xml',
        size: 128,
        destination: '',
        filename: '',
        path: '',
        buffer: Buffer.alloc(0),
      },
      cb,
    );

    expect(cb).toHaveBeenCalledTimes(1);
    const [err, accepted] = cb.mock.calls[0] as [unknown, boolean];
    expect(accepted).toBe(false);
    expect(err).toBeInstanceOf(DomainError);
    expect(err).toMatchObject({
      code: 'INVALID_IMAGE_MIME_TYPE',
      category: 'VALIDATION',
    });
  });
});
