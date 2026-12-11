# Platform Cloudinary

Shared `@Global()` media infrastructure module (`CloudinaryModule` + `CloudinaryService` + `createImageMulterOptions`) for **server-side Multer** image uploads and deletion:

- **Multer Memory Config** (`createImageMulterOptions`): Configures `memoryStorage()`, file size limits, and MIME type filtering for Nest `FileInterceptor` / `FilesInterceptor`.
- **Upload** (`uploadImage`, `uploadImages`): Validates `allowedFormats` (`jpg,jpeg,png,webp,avif`) against the Multer `Buffer` header bytes and streams directly to Cloudinary via `upload_stream`, converting stored images to **`webp`** by default.
- **Delete** (`deleteImage`, `deleteImages`): Removes single or batched (`1–100`) assets from Cloudinary with CDN invalidation and `DomainError` mapping.

See [Cloudinary Technology Guide](../../../docs/technologies/cloudinary.md) for architecture diagrams, sequence flows, and controller/service examples.
