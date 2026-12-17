# Frontend Integration Guide — 360° Virtual Apartment Tours

Base path: `/api/v1`

> **Important difference from FE-03 mock assumptions:**
> Public viewing and landlord editing use **separate `GET` endpoints**:
> - **Public viewer (no auth):** `GET /api/v1/apartments/:apartmentId/tour` — returns `published` tours only (`404 TOUR_NOT_FOUND` for drafts).
> - **Landlord editor (Bearer JWT):** `GET /api/v1/landlord/apartments/:apartmentId/tour` — returns both `draft` and `published` tours for the apartment owner (or `admin`).

---

## 1. Endpoints Overview

| Action | Method & Path | Auth / Role |
| :--- | :--- | :--- |
| View published tour (tenant/public) | `GET /api/v1/apartments/:apartmentId/tour` | `@Public()` |
| Load tour in editor (draft or published) | `GET /api/v1/landlord/apartments/:apartmentId/tour` | `Bearer` (`landlord` owner or `admin`) |
| Upload a room panorama (+ optional thumbnail) | `POST /api/v1/apartments/:apartmentId/tour/panoramas` | `Bearer` (`landlord` owner or `admin`) |
| Save draft or publish tour | `PUT /api/v1/apartments/:apartmentId/tour` | `Bearer` (`landlord` owner or `admin`) |
| Delete a room panorama & clean up links | `DELETE /api/v1/apartments/:apartmentId/tour/panoramas/:nodeId` | `Bearer` (`landlord` owner or `admin`) |

---

## 2. Endpoint Contracts

### 2.1 Get Published Tour (Public Viewer)

```http
GET /api/v1/apartments/:apartmentId/tour
```

- **Path params:** `apartmentId` (positive numeric string, e.g. `"42"`).
- **Responses:**
  - `200 OK`:
    ```json
    {
      "apartment_id": "42",
      "status": "published",
      "start_node": "living",
      "updated_at": "2026-12-17T19:50:00.000Z",
      "nodes": [
        {
          "id": "living",
          "name": "Living Room",
          "panorama": "https://res.cloudinary.com/.../pano_123.webp",
          "thumbnail": "https://res.cloudinary.com/.../pano_thumb_123.webp",
          "width": 4096,
          "height": 2048,
          "initial_view": { "yaw": 0, "pitch": 0 },
          "links": [
            { "node_id": "kitchen", "yaw": 80, "pitch": -12 }
          ]
        }
      ]
    }
    ```
  - `400 Bad Request`: invalid `apartmentId` format.
  - `404 Not Found` (`TOUR_NOT_FOUND`): apartment has no tour or tour is still in `draft`.

---

### 2.2 Get Tour for Editor (Draft or Published)

```http
GET /api/v1/landlord/apartments/:apartmentId/tour
Authorization: Bearer <access_token>
```

- **Roles:** `landlord` (must own the apartment) or `admin`.
- **Responses:**
  - `200 OK`: same JSON shape as `GET /api/v1/apartments/:apartmentId/tour`, with `status: "draft" | "published"`.
  - `401 Unauthorized` / `403 Forbidden` (`APARTMENT_ACCESS_DENIED`).
  - `404 Not Found` (`APARTMENT_NOT_FOUND` or `TOUR_NOT_FOUND`).

---

### 2.3 Upload Room Panorama

```http
POST /api/v1/apartments/:apartmentId/tour/panoramas
Authorization: Bearer <access_token>
Content-Type: multipart/form-data
```

- **Roles:** `landlord` (owner) or `admin`.
- **Rate limit:** Upload throttle applied (`@ThrottleUpload()`).
- **Multipart fields:**
  - `file` *(required)*: 2:1 equirectangular 360° image (`image/jpeg`, `image/png`, `image/webp`, or `image/avif`).
  - `thumbnail` *(optional)*: room thumbnail image (`image/jpeg`, `image/png`, `image/webp`, or `image/avif`). If omitted, `thumbnail_url` falls back to the uploaded panorama URL.
  - `node_id` *(optional)*: string matching `^[a-zA-Z0-9_-]{1,100}$`. Pass an existing `node_id` to replace that room's image (the old Cloudinary asset is automatically deleted). If omitted, the backend generates `node_<12-hex-chars>`.
- **Validation & Limits:**
  - Max file size per file: `UPLOAD_MAX_FILE_SIZE_MB` (default **5 MB**). Since FE-03 resizes panoramas client-side to `4096×2048` WebP (~1–2 MB), uploads fit comfortably.
  - Aspect ratio check: `1.9 <= width / height <= 2.1` (verified after upload; non-2:1 uploads are rejected and automatically rolled back from Cloudinary).
- **Response (`201 Created`):**
  ```json
  {
    "node_id": "node_a1b2c3d4e5f6",
    "url": "https://res.cloudinary.com/.../pano_xxx.webp",
    "thumbnail_url": "https://res.cloudinary.com/.../pano_thumb_yyy.webp",
    "width": 4096,
    "height": 2048
  }
  ```

---

### 2.4 Save Draft or Publish Tour

```http
PUT /api/v1/apartments/:apartmentId/tour
Authorization: Bearer <access_token>
Content-Type: application/json
```

- **Roles:** `landlord` (owner) or `admin`.
- **Request Body:**
  ```json
  {
    "status": "published",
    "start_node": "node_a1b2c3d4e5f6",
    "nodes": [
      {
        "id": "node_a1b2c3d4e5f6",
        "name": "Living Room",
        "panorama": "https://res.cloudinary.com/.../pano_xxx.webp",
        "thumbnail": "https://res.cloudinary.com/.../pano_thumb_yyy.webp",
        "width": 4096,
        "height": 2048,
        "initial_view": { "yaw": 0, "pitch": 0 },
        "links": [
          { "node_id": "node_f6e5d4c3b2a1", "yaw": 85.5, "pitch": -10 }
        ]
      }
    ]
  }
  ```
- **Schema & Graph Rules:**
  - `nodes`: array of 0–50 rooms (`id`: `^[a-zA-Z0-9_-]{1,100}$`, `name`: 2–40 chars, `yaw`: `0..360`, `pitch`: `-90..90`).
  - Every `panorama` and `thumbnail` URL **must** come from `POST .../tour/panoramas` for the same apartment (`TOUR_UNOWNED_ASSET_URL` otherwise).
  - No duplicate `id`s, no self-links (`link.node_id === node.id`), no links to missing `node_id`s.
  - When `status === "published"`:
    - At least 1 room is required.
    - `start_node` must be non-null and exist in `nodes`.
    - Every room must be reachable from `start_node` via BFS over `links`.
  - *(Note: Two links within 15° of each other are treated as a frontend-only warning and do not block `PUT`.)*
- **Response (`200 OK`):** returns the saved `TourResponseDto` (same shape as `GET`).

---

### 2.5 Delete Room Panorama

```http
DELETE /api/v1/apartments/:apartmentId/tour/panoramas/:nodeId
Authorization: Bearer <access_token>
```

- **Roles:** `landlord` (owner) or `admin`.
- **Behavior:**
  1. Deletes the asset record from `apartment_tour_assets`.
  2. If the saved `apartment_tours` JSON references `:nodeId`, removes the node and any incoming links pointing to it, updates `start_node` if needed, and demotes `status` from `published` to `draft` if the remaining graph is no longer publishable.
  3. Deletes the image(s) from Cloudinary.
- **Response:** `204 No Content`.

---

## 3. Recommended `src/api/tours.js` Client

```js
import api from './axios'; // your configured Axios instance with Bearer interceptor

/**
 * Public viewer: fetches published tour only.
 */
export async function getTour(apartmentId) {
  const { data } = await api.get(`/apartments/${apartmentId}/tour`);
  return data;
}

/**
 * Landlord editor: fetches draft or published tour for an owned apartment.
 */
export async function getEditorTour(apartmentId) {
  const { data } = await api.get(`/landlord/apartments/${apartmentId}/tour`);
  return data;
}

/**
 * Uploads a 2:1 equirectangular panorama (+ optional thumbnail) before saving the tour.
 * Always use the returned `node_id`, `url`, and `thumbnail_url` in `saveTour`.
 */
export async function uploadPanorama(apartmentId, { file, thumbnail, nodeId } = {}) {
  const formData = new FormData();
  formData.append('file', file);
  if (thumbnail) {
    formData.append('thumbnail', thumbnail);
  }
  if (nodeId) {
    formData.append('node_id', nodeId);
  }

  const { data } = await api.post(
    `/apartments/${apartmentId}/tour/panoramas`,
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  );
  return data;
}

/**
 * Saves draft or publishes the complete tour graph.
 */
export async function saveTour(apartmentId, tour) {
  const { data } = await api.put(`/apartments/${apartmentId}/tour`, {
    status: tour.status,
    start_node: tour.start_node ?? null,
    nodes: tour.nodes,
  });
  return data;
}

/**
 * Deletes a room's panorama asset and cleans up any tour references.
 */
export async function deletePanorama(apartmentId, nodeId) {
  await api.delete(`/apartments/${apartmentId}/tour/panoramas/${nodeId}`);
}
```

---

## 4. Error Codes Reference

All errors follow the standard `GlobalExceptionFilter` envelope (`{ statusCode, code, message, ... }`).

| HTTP Status | `code` | Meaning |
| :--- | :--- | :--- |
| `400` | `INVALID_ID` | `apartmentId` is not a positive integer ID |
| `400` | `FILE_REQUIRED` | Missing `file` field in `POST .../panoramas` |
| `400` | `INVALID_IMAGE_MIME_TYPE` / `INVALID_IMAGE_FORMAT` | Unsupported image file type |
| `400` | `INVALID_PANORAMA_ASPECT_RATIO` | Image ratio is outside `1.9..2.1` |
| `400` | `TOUR_DUPLICATE_NODE_ID` | Duplicate room `id` in `nodes` |
| `400` | `TOUR_INVALID_START_NODE` | `start_node` missing or not in `nodes` |
| `400` | `TOUR_SELF_LINK` | A room links to itself |
| `400` | `TOUR_INVALID_LINK_TARGET` | A link targets a non-existent `node_id` |
| `400` | `TOUR_EMPTY_ON_PUBLISH` | Cannot publish a tour with 0 rooms |
| `400` | `TOUR_UNREACHABLE_ROOMS` | One or more rooms cannot be reached from `start_node` |
| `400` | `TOUR_UNOWNED_ASSET_URL` | Node `panorama` or `thumbnail` URL was not uploaded to this apartment |
| `403` | `APARTMENT_ACCESS_DENIED` | Caller is neither the apartment's landlord nor an `admin` |
| `404` | `APARTMENT_NOT_FOUND` | Apartment does not exist |
| `404` | `TOUR_NOT_FOUND` | No tour exists yet (or tour is still `draft` on the public endpoint) |
| `404` | `TOUR_ASSET_NOT_FOUND` | `nodeId` does not exist for this apartment |
| `413` | — | Uploaded file exceeds `UPLOAD_MAX_FILE_SIZE_MB` (default 5 MB) |
