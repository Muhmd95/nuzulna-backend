# Cloudinary & Multer Integration Guide (`src/platform/cloudinary/`)

This guide explains how **Cloudinary** is integrated into **Nuzulna Backend** as a shared `@Global()` platform module (`CloudinaryModule`) using **Multer (`memoryStorage`)** — with **no standalone media endpoints** in `platform/`.

Just like `DatabaseModule` (`src/platform/database/`) provides `PrismaService` to domain modules, `CloudinaryModule` provides `CloudinaryService` (with `upload` and `delete` functions), `createImageMulterOptions`, and reusable Zod DTOs so each business module (`Identity`, `Properties`, etc.) handles image uploads and cleanup directly inside its own endpoints with its own authentication, ownership checks, and database persistence.

---

## 1. Architecture & Flow Diagrams

### 1.1 Platform Integration Architecture

```mermaid
flowchart LR
    FE["Frontend Client<br/>(multipart/form-data)"]
    CLD["Cloudinary API & CDN"]

    subgraph Platform["src/platform/ (Shared Infrastructure)"]
        CFG["ConfigurationService<br/>(.env credentials & size limits)"]
        MULTER["createImageMulterOptions()<br/>(memoryStorage, size & MIME filter)"]
        CLD_MOD["CloudinaryModule (@Global)<br/>CloudinaryService (upload / delete)"]
    end

    subgraph Modules["src/modules/ (Domain Endpoints)"]
        ID["Identity Module<br/>(e.g., profile avatar)"]
        PROP["Properties Module<br/>(e.g., apartment photos)"]
        DB[("PostgreSQL<br/>(stores url / public_id)")]
    end

    CFG --> CLD_MOD
    FE -->|"1. multipart/form-data"| MULTER
    MULTER -->|"2. Validated Multer buffer"| ID
    MULTER -->|"2. Validated Multer buffer"| PROP
    ID -->|"3. uploadImage / deleteImage"| CLD_MOD
    PROP -->|"3. uploadImages / deleteImages"| CLD_MOD
    CLD_MOD -->|"4. upload_stream (WebP) / destroy"| CLD
    ID -->|"5. Save url / public_id"| DB
    PROP -->|"5. Save url / public_id"| DB
```

---

### 1.2 Upload Flow (Multer Memory Buffer → Cloudinary `upload_stream` → WebP)

1. The frontend sends `multipart/form-data` with the image file(s) to a **domain endpoint**.
2. Nest's `FileInterceptor` / `FilesInterceptor` with `createImageMulterOptions()` parses the file into memory (`memoryStorage()`, zero disk temp files) and rejects unsupported MIME types or oversized files immediately.
3. The domain service checks domain rules (auth, ownership, photo count limits) and calls `CloudinaryService.uploadImage(...)` or `uploadImages(...)`.
4. `CloudinaryService` validates the buffer (size, MIME type, and image header bytes against `allowedFormats`, `jpg,jpeg,png,webp,avif` by default), streams it directly to Cloudinary (`upload_stream`), and converts the stored asset to **WebP** (`format: 'webp'`) on Cloudinary's servers before saving.
5. Cloudinary returns `{ public_id, secure_url, width, height, format, bytes }`, which the domain service saves in PostgreSQL.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant FE as Frontend
    participant MUL as Multer Interceptor<br/>(memoryStorage)
    participant DOM as Domain Endpoint & Service<br/>(Identity / Properties)
    participant CLD_SVC as CloudinaryService<br/>(src/platform/cloudinary)
    participant CLD as Cloudinary Uploader API
    participant DB as PostgreSQL

    User->>FE: Selects image(s)
    FE->>MUL: POST domain endpoint (multipart/form-data)
    Note over MUL: Checks size limit & MIME type<br/>Stores bytes in req.file.buffer (RAM)
    alt Invalid MIME or oversized file
        MUL-->>FE: 400 / 413 JSON error (GlobalExceptionFilter)
    else Valid image file
        MUL->>DOM: Passes Express.Multer.File
        Note over DOM: Enforces auth, ownership & DB rules
        DOM->>CLD_SVC: uploadImage(file, { folder, publicIdPrefix })
        CLD_SVC->>CLD: upload_stream (format: "webp")
        Note over CLD: Converts image to WebP before saving
        CLD-->>CLD_SVC: { public_id, secure_url, width, height, format: "webp", bytes }
        CLD_SVC-->>DOM: UploadedImageDto
        DOM->>DB: Persist url / public_id
        DB-->>DOM: Saved
        DOM-->>FE: 200/201 Domain response
    end
```

---

### 1.3 Batch Upload Rollback & Deletion Flow

```mermaid
sequenceDiagram
    autonumber
    participant DOM as Domain Service
    participant CLD_SVC as CloudinaryService
    participant CLD as Cloudinary API
    participant DB as PostgreSQL

    Note over DOM,CLD: Case 1: Batch upload fails partway through
    DOM->>CLD_SVC: uploadImages([file1, file2], { folder })
    CLD_SVC->>CLD: upload_stream(file1) → OK (apt_1)
    CLD_SVC->>CLD: upload_stream(file2) → Error
    CLD_SVC->>CLD: api.delete_resources([".../apt_1"], { invalidate: true })
    CLD_SVC-->>DOM: Throws mapped DomainError (no orphaned file left)

    Note over DOM,CLD: Case 2: Domain deletes record(s)
    DOM->>DB: Delete DB row(s), read stored public_id(s)
    DOM->>CLD_SVC: deleteImage({ publicId }) or deleteImages(publicIds)
    CLD_SVC->>CLD: uploader.destroy / api.delete_resources (invalidate: true)
    CLD-->>CLD_SVC: { result: "ok" } / { deleted: { ... } }
    CLD_SVC-->>DOM: DeletedImageResultDto / BatchDeleteImagesResult
```

---

## 2. Environment Configuration

Add the following variables to `.env` (see `.env.example`):

```env
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
CLOUDINARY_BASE_FOLDER=nuzulna
UPLOAD_MAX_FILE_SIZE_MB=5
```

Validation rules in `src/platform/configuration/env.schema.ts`:
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are optional when all three are omitted (allowing non-media tests and local dev to boot without Cloudinary credentials).
- If **any** of the three credentials is set, **all three** must be provided or startup validation fails.
- `UPLOAD_MAX_FILE_SIZE_MB` defaults to `5` (`1–20` MB allowed).
- Calling `CloudinaryService` without credentials throws `DomainError.internal('CLOUDINARY_NOT_CONFIGURED', ...)`.

---

## 3. Multer Config & `CloudinaryService` API

### 3.1 `createImageMulterOptions(options?)` (`src/platform/cloudinary/multer.config.ts`)
Returns NestJS `MulterOptions` using `memoryStorage()` (zero disk temp files):

| Option | Default | Description |
| :--- | :--- | :--- |
| `maxFileSizeBytes` | `5 * 1024 * 1024` (5 MB) | Max size per uploaded file. |
| `allowedMimeTypes` | `['image/jpeg', 'image/png', 'image/webp', 'image/avif']` | Rejected files throw `DomainError.validation('INVALID_IMAGE_MIME_TYPE', ...)`. |
| `maxFiles` | `undefined` | Optional max number of files in multipart upload. |

*(Oversized files trigger Multer's `LIMIT_FILE_SIZE`, mapped to HTTP `413`.)*

### 3.2 `CloudinaryService` (`src/platform/cloudinary/cloudinary.service.ts`)

| Method | Purpose | Returns |
| :--- | :--- | :--- |
| `uploadImage(file, options)` | Validates & streams 1 `Express.Multer.File` buffer to Cloudinary, converting to `webp` by default | `Promise<UploadedImageDto>` (`{ public_id, url, width, height, format, bytes }`) |
| `uploadImages(files, options)` | Validates & uploads `1–10` files; auto-deletes already-uploaded items in the batch if one fails | `Promise<readonly UploadedImageDto[]>` |
| `deleteImage(options)` | Deletes 1 asset by `publicId` via `cloudinary.uploader.destroy` (`invalidate: true` default) | `Promise<DeletedImageResultDto>` (`{ public_id, deleted, result }`) |
| `deleteImages(publicIds, options?)` | Batch deletes `1–100` assets via `cloudinary.api.delete_resources` | `Promise<BatchDeleteImagesResult>` (`{ items }`) |

**`UploadImageOptions`:**
- `folder` (`string`, required): Subfolder relative to `CLOUDINARY_BASE_FOLDER` (e.g., `'avatars'` or `'apartments/42'`).
- `publicIdPrefix` (`string`, default `'img'`): Prefix for UUID-based `public_id`.
- `publicId` (`string`, optional): Explicit asset ID (e.g., `'user_42'` with `overwrite: true`).
- `allowedFormats` (`readonly string[]`, default `['jpg', 'jpeg', 'png', 'webp', 'avif']`): Enforced locally against the uploaded file header bytes before streaming to Cloudinary.
- `storageFormat` (`string`, default `'webp'`): Format Cloudinary converts and stores the image as.
- `deliveryType` (`'upload' | 'authenticated'`, default `'upload'`).
- `overwrite` (`boolean`, default `false`).

### 3.3 Error Mapping
All errors are mapped to `DomainError` (`src/shared/errors/index.js`) and formatted consistently by `GlobalExceptionFilter`:

| Condition | `DomainError` Category | `errorCode` |
| :--- | :--- | :--- |
| Missing `CLOUDINARY_*` credentials | `INTERNAL` (`500`) | `CLOUDINARY_NOT_CONFIGURED` |
| Missing/empty file buffer | `VALIDATION` (`400`) | `FILE_REQUIRED` |
| File exceeds `UPLOAD_MAX_FILE_SIZE_MB` | `VALIDATION` (`400`) / Multer `413` | `FILE_TOO_LARGE` / `LIMIT_FILE_SIZE` |
| Unsupported MIME type or invalid/disallowed image file format | `VALIDATION` (`400`) | `INVALID_IMAGE_MIME_TYPE`, `INVALID_IMAGE_FORMAT` |
| Invalid `folder`, `publicId`, `allowedFormats`, `storageFormat`, or empty/oversized batch | `VALIDATION` (`400`) | `INVALID_MEDIA_FOLDER`, `INVALID_MEDIA_PUBLIC_ID`, `INVALID_ALLOWED_FORMATS`, `INVALID_STORAGE_FORMAT`, `FILES_REQUIRED`, `TOO_MANY_FILES`, `EMPTY_MEDIA_PUBLIC_IDS`, `TOO_MANY_MEDIA_PUBLIC_IDS` |
| Cloudinary HTTP `400` | `VALIDATION` (`400`) | `CLOUDINARY_INVALID_REQUEST` |
| Cloudinary HTTP `401` / `403` | `INTERNAL` (`500`) | `CLOUDINARY_AUTH_FAILED` |
| Cloudinary HTTP `404` | `NOT_FOUND` (`404`) | `CLOUDINARY_ASSET_NOT_FOUND` |
| Cloudinary HTTP `420` / `429` | `INTERNAL` (`500`) | `CLOUDINARY_RATE_LIMITED` |
| Unexpected Cloudinary SDK/stream failure | `INTERNAL` (`500`) | `CLOUDINARY_UPLOAD_FAILED` / `CLOUDINARY_DELETE_FAILED` / `CLOUDINARY_OPERATION_FAILED` |

---

## 4. Domain Module Usage Example

### 4.1 Controller (`FileInterceptor` / `FilesInterceptor` + Swagger)

> [!IMPORTANT]
> **Frontend `FormData` Field Name Must Match the Interceptor:**
> The first argument passed to `FileInterceptor('<fieldName>', ...)` or `FilesInterceptor('<fieldName>', ...)` defines the exact multipart form key that the frontend must append (`formData.append('<fieldName>', file)`).
> - If the frontend sends a different key (for example `'avatar'` when the controller expects `'file'`), Multer rejects the request with `400 Bad Request` (`LIMIT_UNEXPECTED_FILE`).
> - Cloudinary itself does **not** depend on this field name because `CloudinaryService` streams `file.buffer` directly via `upload_stream`.
> - Also match `@ApiBody` property names (`file` / `files`) so Swagger UI sends the same field key.

```typescript
import {
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type {} from 'multer';
import { createImageMulterOptions } from '../../../../platform/cloudinary/multer.config.js';
import { UploadedImageDto } from '../../../../platform/cloudinary/dto/cloudinary.dto.js';
import { InventoryService } from './inventory.service.js';

@ApiTags('Properties - Inventory')
@Controller('apartments')
export class InventoryController {
  constructor(
    @Inject(InventoryService)
    private readonly service: InventoryService,
  ) {}

  @Post(':apartmentId/photo')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor('file', createImageMulterOptions()))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({ summary: 'Upload a single apartment photo' })
  @ApiResponse({ status: HttpStatus.CREATED, type: UploadedImageDto })
  async uploadApartmentPhoto(
    @Param('apartmentId') apartmentId: string,
    @UploadedFile() file: Express.Multer.File,
  ): Promise<UploadedImageDto> {
    return this.service.addApartmentPhoto(apartmentId, file);
  }

  @Post(':apartmentId/photos')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    FilesInterceptor('files', 10, createImageMulterOptions({ maxFiles: 10 })),
  )
  @ApiConsumes('multipart/form-data')
  async uploadApartmentPhotos(
    @Param('apartmentId') apartmentId: string,
    @UploadedFiles() files: Express.Multer.File[],
  ): Promise<readonly UploadedImageDto[]> {
    return this.service.addApartmentPhotos(apartmentId, files);
  }
}
```

### 4.2 Service (`uploadImage`, `uploadImages`, `deleteImage`, `deleteImages`)

```typescript
import { Inject, Injectable } from '@nestjs/common';
import { CloudinaryService } from '../../../../platform/cloudinary/cloudinary.service.js';
import type { MulterUploadedFile } from '../../../../platform/cloudinary/cloudinary.types.js';
import type { UploadedImageDto } from '../../../../platform/cloudinary/dto/cloudinary.dto.js';

@Injectable()
export class InventoryService {
  constructor(
    @Inject(CloudinaryService)
    private readonly cloudinary: CloudinaryService,
  ) {}

  async addApartmentPhoto(
    apartmentId: string,
    file: MulterUploadedFile,
  ): Promise<UploadedImageDto> {
    const uploaded = await this.cloudinary.uploadImage(file, {
      folder: `apartments/${apartmentId}`,
      publicIdPrefix: 'apt',
    });

    // Save uploaded.url and/or uploaded.public_id in apartment_photos via repository
    return uploaded;
  }

  async addApartmentPhotos(
    apartmentId: string,
    files: readonly MulterUploadedFile[],
  ): Promise<readonly UploadedImageDto[]> {
    return this.cloudinary.uploadImages(files, {
      folder: `apartments/${apartmentId}`,
      publicIdPrefix: 'apt',
    });
  }

  async removeApartmentPhoto(publicId: string): Promise<void> {
    await this.cloudinary.deleteImage({ publicId });
  }
}
```

### 4.3 Frontend `FormData` Example (Matching Field Names)

```typescript
// Single upload -> matches FileInterceptor('file', ...)
const singleForm = new FormData();
singleForm.append('file', selectedFile); // MUST match 'file'

await fetch(`/api/v1/apartments/${apartmentId}/photo`, {
  method: 'POST',
  body: singleForm, // Do NOT manually set Content-Type; browser adds multipart boundary
});

// Multi upload -> matches FilesInterceptor('files', ...)
const multiForm = new FormData();
for (const file of selectedFiles) {
  multiForm.append('files', file); // MUST match 'files'
}

await fetch(`/api/v1/apartments/${apartmentId}/photos`, {
  method: 'POST',
  body: multiForm,
});
```
