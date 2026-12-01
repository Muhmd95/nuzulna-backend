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

/**
 * Generic Cloudinary platform service using Multer memory buffers.
 *
 * Exposes `upload` and `delete` operations for domain modules:
 * - Streams Multer file buffers directly to Cloudinary via `upload_stream`
 *   (no temp files written to disk) and converts images to WebP before saving.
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
    const validFile = validateUploadedFile(file, options, credentials);
    const relativeFolder = validateFolder(options.folder);
    const fullFolder = `${credentials.baseFolder.replace(/\/+$/, '')}/${relativeFolder}`;

    const allowedFormats = resolveAllowedFormats(options.allowedFormats);
    const storageFormat = resolveStorageFormat(options.storageFormat);
    const deliveryType = options.deliveryType ?? MediaDeliveryType.UPLOAD;
    const publicId = resolvePublicId(options.publicId, options.publicIdPrefix);

    this.configureClient(credentials);

    const uploadOptions: UploadApiOptions = {
      folder: fullFolder,
      public_id: publicId,
      resource_type: 'image',
      type: deliveryType,
      allowed_formats: [...allowedFormats],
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
    for (const file of files) {
      validateUploadedFile(file, options, credentials);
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

  return file;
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
