import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface.js';
import { DomainError } from '../../shared/errors/index.js';
import {
  DEFAULT_ALLOWED_IMAGE_MIME_TYPES,
  DEFAULT_MAX_FILE_SIZE_BYTES,
} from './cloudinary.types.js';

export interface ImageMulterConfigOptions {
  readonly maxFileSizeBytes?: number | undefined;
  readonly allowedMimeTypes?: readonly string[] | undefined;
  readonly maxFiles?: number | undefined;
}

/**
 * Builds Multer options using memoryStorage (zero disk temp files) for image endpoints.
 *
 * Domain controllers pass this directly to Nest's `FileInterceptor` or `FilesInterceptor`:
 * `@UseInterceptors(FileInterceptor('file', createImageMulterOptions()))`
 */
export function createImageMulterOptions(
  options: ImageMulterConfigOptions = {},
): MulterOptions {
  const maxFileSizeBytes =
    options.maxFileSizeBytes ?? DEFAULT_MAX_FILE_SIZE_BYTES;
  const allowedMimeTypes = new Set(
    (options.allowedMimeTypes ?? DEFAULT_ALLOWED_IMAGE_MIME_TYPES).map((mime) =>
      mime.toLowerCase(),
    ),
  );

  return {
    limits: {
      fileSize: maxFileSizeBytes,
      ...(options.maxFiles !== undefined ? { files: options.maxFiles } : {}),
    },
    fileFilter: (_req, file, callback) => {
      const normalizedMime = file.mimetype.trim().toLowerCase();
      if (!allowedMimeTypes.has(normalizedMime)) {
        callback(
          DomainError.validation(
            'INVALID_IMAGE_MIME_TYPE',
            `Unsupported image MIME type "${file.mimetype}". Allowed types: ${Array.from(allowedMimeTypes).join(', ')}.`,
          ),
          false,
        );
        return;
      }
      callback(null, true);
    },
  };
}
