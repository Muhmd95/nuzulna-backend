import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { v2 as cloudinary, type UploadApiOptions } from 'cloudinary';
import { Logger } from 'nestjs-pino';
import { ConfigurationService } from '../configuration/configuration.service.js';
import { DomainError } from '../../shared/errors/index.js';
import {
  type BatchDeleteImagesResult,
  type BatchDeleteItemResult,
  type CloudinaryCredentials,
  DEFAULT_ALLOWED_IMAGE_FORMATS,
  DEFAULT_ALLOWED_IMAGE_MIME_TYPES,
  DEFAULT_STORAGE_IMAGE_FORMAT,
  type DeleteImageOptions,
  type DeleteImagesOptions,
  MAX_BATCH_DELETE_ASSETS,
  MAX_BATCH_UPLOAD_ASSETS,
  MediaDeliveryType,
  type MulterUploadedFile,
  type UploadImageOptions,
} from './cloudinary.types.js';
import {
  CloudinaryFolderSchema,
  CloudinaryPublicIdSchema,
  DeletedImageResultDto,
  UploadedImageDto,
} from './dto/cloudinary.dto.js';

const IDENTIFIER_PATTERN = /^[a-zA-Z0-9_-]+$/;
const MIN_IMAGE_HEADER_BYTES = 12;

/**
 * Generic Cloudinary platform service using Multer memory buffers.
 *
 * Exposes `upload` and `delete` operations for domain modules:
 * - Validates file size, MIME type, and actual image header bytes against `allowedFormats`,
 *   then streams Multer file buffers directly to Cloudinary via `upload_stream`
 *   (no temp files written to disk) with `format` (default `webp`) so Cloudinary converts
 *   all accepted uploads before saving.
 * - Deletes single or batched assets with CDN cache invalidation and `DomainError` mapping.
 */
@Injectable()
export class CloudinaryService {
  constructor(
    @Inject(ConfigurationService)
    private readonly config: ConfigurationService,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  /**
   * Streams a single Multer file buffer to Cloudinary and converts it to WebP by default.
   */
  async uploadImage(
    file: MulterUploadedFile | undefined,
    options: UploadImageOptions,
  ): Promise<UploadedImageDto> {
    const credentials = this.requireCredentials();
    const allowedFormats = resolveAllowedFormats(options.allowedFormats);
    const validFile = validateUploadedFile(
      file,
      options,
      credentials,
      allowedFormats,
    );
    const relativeFolder = validateFolder(options.folder);
    const fullFolder = `${credentials.baseFolder.replace(/\/+$/, '')}/${relativeFolder}`;

    const storageFormat = resolveStorageFormat(options.storageFormat);
    const deliveryType = options.deliveryType ?? MediaDeliveryType.UPLOAD;
    const publicId = resolvePublicId(options.publicId, options.publicIdPrefix);

    this.configureClient(credentials);

    // Omit `allowed_formats` from Cloudinary upload params because Cloudinary skips `format`
    // conversion for any asset whose input format is listed in `allowed_formats`.
    const uploadOptions: UploadApiOptions = {
      folder: fullFolder,
      public_id: publicId,
      resource_type: 'image',
      type: deliveryType,
      format: storageFormat,
      overwrite: options.overwrite ?? false,
    };

    try {
      const uploaded = await this.streamBufferToCloudinary(
        validFile.buffer,
        uploadOptions,
      );

      this.logger.log(
        {
          publicId: uploaded.public_id,
          folder: fullFolder,
          format: uploaded.format,
          bytes: uploaded.bytes,
        },
        'Image uploaded to Cloudinary',
      );

      return uploaded;
    } catch (error: unknown) {
      throw mapCloudinaryError(error, 'upload image');
    }
  }

  /**
   * Uploads multiple Multer file buffers to Cloudinary.
   * Rolls back already-uploaded assets in the batch if any file upload fails.
   */
  async uploadImages(
    files: readonly MulterUploadedFile[] | undefined,
    options: UploadImageOptions,
  ): Promise<readonly UploadedImageDto[]> {
    const credentials = this.requireCredentials();
    if (!files || files.length === 0) {
      throw DomainError.validation(
        'FILES_REQUIRED',
        'At least one image file is required.',
      );
    }
    if (files.length > MAX_BATCH_UPLOAD_ASSETS) {
      throw DomainError.validation(
        'TOO_MANY_FILES',
        `At most ${MAX_BATCH_UPLOAD_ASSETS} image files can be uploaded per request.`,
      );
    }

    // Validate all files up front before streaming any of them to Cloudinary.
    const allowedFormats = resolveAllowedFormats(options.allowedFormats);
    for (const file of files) {
      validateUploadedFile(file, options, credentials, allowedFormats);
    }
    validateFolder(options.folder);

    const uploaded: UploadedImageDto[] = [];
    try {
      for (const file of files) {
        const result = await this.uploadImage(file, options);
        uploaded.push(result);
      }
      return uploaded;
    } catch (error: unknown) {
      if (uploaded.length > 0) {
        try {
          await this.deleteImages(
            uploaded.map((item) => item.public_id),
            {
              deliveryType: options.deliveryType,
              invalidate: true,
            },
          );
        } catch (cleanupError: unknown) {
          this.logger.warn(
            {
              err: cleanupError,
              orphanedPublicIds: uploaded.map((item) => item.public_id),
            },
            'Failed to clean up partial batch uploads from Cloudinary',
          );
        }
      }
      throw error;
    }
  }

  /**
   * Deletes a single image asset from Cloudinary by `public_id`.
   */
  async deleteImage(
    options: DeleteImageOptions,
  ): Promise<DeletedImageResultDto> {
    const credentials = this.requireCredentials();
    const publicId = validatePublicId(options.publicId);
    const deliveryType = options.deliveryType ?? MediaDeliveryType.UPLOAD;
    const invalidate = options.invalidate ?? true;

    this.configureClient(credentials);

    try {
      const response: unknown = await cloudinary.uploader.destroy(publicId, {
        resource_type: 'image',
        type: deliveryType,
        invalidate,
      });

      const result = extractDestroyResult(response);
      const deleted = result === 'ok';

      this.logger.log(
        { publicId, deliveryType, result },
        'Cloudinary image deletion completed',
      );

      return DeletedImageResultDto.create({
        public_id: publicId,
        deleted,
        result,
      } satisfies DeletedImageResultDto);
    } catch (error: unknown) {
      throw mapCloudinaryError(error, 'delete image');
    }
  }

  /**
   * Deletes up to 100 image assets from Cloudinary in one Admin API call.
   */
  async deleteImages(
    publicIds: readonly string[],
    options?: DeleteImagesOptions,
  ): Promise<BatchDeleteImagesResult> {
    const credentials = this.requireCredentials();
    const validatedIds = validatePublicIdBatch(publicIds);
    const deliveryType = options?.deliveryType ?? MediaDeliveryType.UPLOAD;
    const invalidate = options?.invalidate ?? true;

    this.configureClient(credentials);

    try {
      const response: unknown = await cloudinary.api.delete_resources(
        [...validatedIds],
        {
          resource_type: 'image',
          type: deliveryType,
          invalidate,
        },
      );

      const items = extractBatchDeleteItems(validatedIds, response);

      this.logger.log(
        { count: items.length, deliveryType },
        'Cloudinary batch image deletion completed',
      );

      return { items };
    } catch (error: unknown) {
      throw mapCloudinaryError(error, 'batch delete images');
    }
  }

  private streamBufferToCloudinary(
    buffer: Buffer,
    uploadOptions: UploadApiOptions,
  ): Promise<UploadedImageDto> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        uploadOptions,
        (error, result) => {
          if (error) {
            reject(error);
            return;
          }
          if (!result) {
            reject(
              DomainError.internal(
                'CLOUDINARY_UPLOAD_FAILED',
                'Cloudinary did not return an upload response.',
              ),
            );
            return;
          }

          resolve(
            UploadedImageDto.create({
              public_id: result.public_id,
              url: result.secure_url,
              width: result.width,
              height: result.height,
              format: result.format,
              bytes: result.bytes,
            } satisfies UploadedImageDto),
          );
        },
      );

      stream.on('error', (streamError) => {
        reject(streamError);
      });

      stream.end(buffer);
    });
  }

  private requireCredentials(): CloudinaryCredentials {
    const cloudName = this.config.cloudinaryCloudName;
    const apiKey = this.config.cloudinaryApiKey;
    const apiSecret = this.config.cloudinaryApiSecret;

    if (!cloudName || !apiKey || !apiSecret) {
      throw DomainError.internal(
        'CLOUDINARY_NOT_CONFIGURED',
        'Cloudinary credentials are not configured.',
      );
    }

    return {
      cloudName,
      apiKey,
      apiSecret,
      baseFolder: this.config.cloudinaryBaseFolder,
      maxFileSizeBytes: this.config.uploadMaxFileSizeBytes,
    };
  }

  private configureClient(credentials: CloudinaryCredentials): void {
    cloudinary.config({
      cloud_name: credentials.cloudName,
      api_key: credentials.apiKey,
      api_secret: credentials.apiSecret,
      secure: true,
    });
  }
}

function validateUploadedFile(
  file: MulterUploadedFile | undefined,
  options: UploadImageOptions,
  credentials: CloudinaryCredentials,
  allowedFormats: readonly string[],
): MulterUploadedFile {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw DomainError.validation(
      'FILE_REQUIRED',
      'A non-empty image file is required.',
    );
  }

  if (file.buffer.length > credentials.maxFileSizeBytes) {
    throw DomainError.validation(
      'FILE_TOO_LARGE',
      `Image file exceeds maximum allowed size of ${credentials.maxFileSizeBytes} bytes.`,
    );
  }

  const allowedMimeTypes = (
    options.allowedMimeTypes ?? DEFAULT_ALLOWED_IMAGE_MIME_TYPES
  ).map((mime) => mime.trim().toLowerCase());
  const normalizedMime = file.mimetype.trim().toLowerCase();

  if (!allowedMimeTypes.includes(normalizedMime)) {
    throw DomainError.validation(
      'INVALID_IMAGE_MIME_TYPE',
      `Unsupported image MIME type "${file.mimetype}". Allowed types: ${allowedMimeTypes.join(', ')}.`,
    );
  }

  const detectedFormat = detectImageFormat(file.buffer);
  const normalizedAllowedFormats = new Set(
    allowedFormats.map(normalizeImageFormatAlias),
  );
  if (
    detectedFormat === undefined ||
    !normalizedAllowedFormats.has(detectedFormat)
  ) {
    throw DomainError.validation(
      'INVALID_IMAGE_FORMAT',
      `Unsupported or invalid image file format${detectedFormat ? ` "${detectedFormat}"` : ''}. Allowed formats: ${allowedFormats.join(', ')}.`,
    );
  }

  return file;
}

function normalizeImageFormatAlias(format: string): string {
  return format === 'jpg' ? 'jpeg' : format;
}

function detectImageFormat(buffer: Buffer): string | undefined {
  if (buffer.length < MIN_IMAGE_HEADER_BYTES) {
    return undefined;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  // GIF: GIF87a / GIF89a (detected so spoofed GIFs are named clearly when rejected)
  const header6 = buffer.subarray(0, 6).toString('ascii');
  if (header6 === 'GIF87a' || header6 === 'GIF89a') {
    return 'gif';
  }

  // AVIF: ISO-BMFF `ftyp` box with `avif` or `avis` major/compatible brand
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const boxSize = buffer.readUInt32BE(0);
    const ftypEnd =
      boxSize >= MIN_IMAGE_HEADER_BYTES
        ? Math.min(boxSize, buffer.length)
        : Math.min(32, buffer.length);
    for (let offset = 8; offset + 4 <= ftypEnd; offset += 4) {
      // Skip minor_version field at bytes 12..15.
      if (offset === 12) {
        continue;
      }
      const brand = buffer.subarray(offset, offset + 4).toString('ascii');
      if (brand === 'avif' || brand === 'avis') {
        return 'avif';
      }
    }
  }

  return undefined;
}

function validateFolder(folder: string): string {
  const parsed = CloudinaryFolderSchema.safeParse(folder);
  if (!parsed.success) {
    throw DomainError.validation(
      'INVALID_MEDIA_FOLDER',
      parsed.error.issues[0]?.message ?? 'Invalid Cloudinary folder path.',
    );
  }
  return parsed.data;
}

function validatePublicId(publicId: string): string {
  const parsed = CloudinaryPublicIdSchema.safeParse(publicId);
  if (!parsed.success) {
    throw DomainError.validation(
      'INVALID_MEDIA_PUBLIC_ID',
      parsed.error.issues[0]?.message ?? 'Invalid Cloudinary public_id.',
    );
  }
  return parsed.data;
}

function validatePublicIdBatch(
  publicIds: readonly string[],
): readonly string[] {
  if (publicIds.length === 0) {
    throw DomainError.validation(
      'EMPTY_MEDIA_PUBLIC_IDS',
      'At least one public_id is required for deletion.',
    );
  }
  if (publicIds.length > MAX_BATCH_DELETE_ASSETS) {
    throw DomainError.validation(
      'TOO_MANY_MEDIA_PUBLIC_IDS',
      `At most ${MAX_BATCH_DELETE_ASSETS} assets can be deleted per batch.`,
    );
  }
  return publicIds.map(validatePublicId);
}

function resolveAllowedFormats(
  formats: readonly string[] | undefined,
): readonly string[] {
  if (formats === undefined) {
    return DEFAULT_ALLOWED_IMAGE_FORMATS;
  }
  const normalized = formats
    .map((format) => format.trim().toLowerCase())
    .filter((format) => format.length > 0);
  if (
    normalized.length === 0 ||
    normalized.some((format) => !/^[a-z0-9]+$/.test(format))
  ) {
    throw DomainError.validation(
      'INVALID_ALLOWED_FORMATS',
      'allowedFormats must contain one or more alphanumeric image format extensions.',
    );
  }
  return normalized;
}

function resolveStorageFormat(storageFormat: string | undefined): string {
  const normalized = (storageFormat ?? DEFAULT_STORAGE_IMAGE_FORMAT)
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9]+$/.test(normalized)) {
    throw DomainError.validation(
      'INVALID_STORAGE_FORMAT',
      'storageFormat must be a valid alphanumeric image format extension.',
    );
  }
  return normalized;
}

function resolvePublicId(
  explicitPublicId: string | undefined,
  prefix: string | undefined,
): string {
  if (explicitPublicId !== undefined) {
    const trimmed = explicitPublicId.trim();
    if (!IDENTIFIER_PATTERN.test(trimmed)) {
      throw DomainError.validation(
        'INVALID_MEDIA_PUBLIC_ID',
        'publicId may only contain letters, numbers, underscores, and hyphens.',
      );
    }
    return trimmed;
  }

  const normalizedPrefix = (prefix ?? 'img').trim();
  if (!IDENTIFIER_PATTERN.test(normalizedPrefix)) {
    throw DomainError.validation(
      'INVALID_MEDIA_PREFIX',
      'publicIdPrefix may only contain letters, numbers, underscores, and hyphens.',
    );
  }
  return `${normalizedPrefix}_${randomUUID().replace(/-/g, '')}`;
}

function extractDestroyResult(response: unknown): string {
  if (
    typeof response === 'object' &&
    response !== null &&
    'result' in response &&
    typeof response.result === 'string'
  ) {
    return response.result;
  }
  throw DomainError.internal(
    'CLOUDINARY_DELETE_FAILED',
    'Unexpected response received from Cloudinary destroy API.',
  );
}

function extractBatchDeleteItems(
  publicIds: readonly string[],
  response: unknown,
): readonly BatchDeleteItemResult[] {
  if (
    typeof response !== 'object' ||
    response === null ||
    !('deleted' in response) ||
    typeof response.deleted !== 'object' ||
    response.deleted === null
  ) {
    throw DomainError.internal(
      'CLOUDINARY_DELETE_FAILED',
      'Unexpected response received from Cloudinary batch delete API.',
    );
  }

  const deletedMap = response.deleted as Record<string, unknown>;
  return publicIds.map((publicId) => {
    const rawStatus = deletedMap[publicId];
    const result = typeof rawStatus === 'string' ? rawStatus : 'unknown';
    return {
      public_id: publicId,
      deleted: result === 'deleted',
      result,
    };
  });
}

function mapCloudinaryError(error: unknown, operation: string): never {
  if (error instanceof DomainError) {
    throw error;
  }

  const httpCode = extractHttpCode(error);
  if (httpCode === 400) {
    throw DomainError.validation(
      'CLOUDINARY_INVALID_REQUEST',
      `Cloudinary rejected the ${operation} request.`,
    );
  }
  if (httpCode === 401 || httpCode === 403) {
    throw DomainError.internal(
      'CLOUDINARY_AUTH_FAILED',
      `Cloudinary authentication failed while attempting to ${operation}.`,
    );
  }
  if (httpCode === 404) {
    throw DomainError.notFound(
      'CLOUDINARY_ASSET_NOT_FOUND',
      'Requested asset was not found in Cloudinary.',
    );
  }
  if (httpCode === 420 || httpCode === 429) {
    throw DomainError.internal(
      'CLOUDINARY_RATE_LIMITED',
      `Cloudinary rate limit exceeded while attempting to ${operation}.`,
    );
  }

  throw DomainError.internal(
    'CLOUDINARY_OPERATION_FAILED',
    `Failed to ${operation} with Cloudinary.`,
    { operation },
  );
}

function extractHttpCode(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  if ('http_code' in error && typeof error.http_code === 'number') {
    return error.http_code;
  }
  if (
    'error' in error &&
    typeof error.error === 'object' &&
    error.error !== null &&
    'http_code' in error.error &&
    typeof error.error.http_code === 'number'
  ) {
    return error.error.http_code;
  }
  return undefined;
}
