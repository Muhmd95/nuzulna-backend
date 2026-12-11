export const DEFAULT_ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
] as const;

export const DEFAULT_ALLOWED_IMAGE_FORMATS = [
  'jpg',
  'jpeg',
  'png',
  'webp',
  'avif',
] as const;

export const DEFAULT_STORAGE_IMAGE_FORMAT = 'webp' as const;

export const DEFAULT_MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

export const MAX_BATCH_UPLOAD_ASSETS = 10;
export const MAX_BATCH_DELETE_ASSETS = 100;

export const MediaDeliveryType = {
  UPLOAD: 'upload',
  AUTHENTICATED: 'authenticated',
} as const;

export type MediaDeliveryType =
  (typeof MediaDeliveryType)[keyof typeof MediaDeliveryType];

export interface CloudinaryCredentials {
  readonly cloudName: string;
  readonly apiKey: string;
  readonly apiSecret: string;
  readonly baseFolder: string;
  readonly maxFileSizeBytes: number;
}

/** Structural contract satisfied by `Express.Multer.File` (memoryStorage). */
export interface MulterUploadedFile {
  readonly fieldname: string;
  readonly originalname: string;
  readonly encoding: string;
  readonly mimetype: string;
  readonly size: number;
  readonly buffer: Buffer;
}

export interface UploadImageOptions {
  /** Subfolder relative to CLOUDINARY_BASE_FOLDER (e.g., "avatars" or "apartments/42"). */
  readonly folder: string;
  /** Optional prefix when generating a random public_id (defaults to "img"). */
  readonly publicIdPrefix?: string | undefined;
  /** Optional explicit public_id; when omitted, a UUID-based public_id is generated. */
  readonly publicId?: string | undefined;
  /** Allowed input formats verified against file header bytes before uploading (defaults to jpg,jpeg,png,webp,avif). */
  readonly allowedFormats?: readonly string[] | undefined;
  /** Allowed MIME types checked on the Multer buffer before streaming (defaults to jpeg, png, webp, avif). */
  readonly allowedMimeTypes?: readonly string[] | undefined;
  /** Target stored format converted by Cloudinary before saving (defaults to "webp"). */
  readonly storageFormat?: string | undefined;
  /** Delivery type ("upload" for public CDN, "authenticated" for signed delivery URLs). */
  readonly deliveryType?: MediaDeliveryType | undefined;
  /** Whether an existing asset with the same public_id may be overwritten. */
  readonly overwrite?: boolean | undefined;
}

export interface DeleteImageOptions {
  readonly publicId: string;
  readonly deliveryType?: MediaDeliveryType | undefined;
  readonly invalidate?: boolean | undefined;
}

export interface DeleteImagesOptions {
  readonly deliveryType?: MediaDeliveryType | undefined;
  readonly invalidate?: boolean | undefined;
}

export interface BatchDeleteItemResult {
  readonly public_id: string;
  readonly deleted: boolean;
  readonly result: string;
}

export interface BatchDeleteImagesResult {
  readonly items: readonly BatchDeleteItemResult[];
}
