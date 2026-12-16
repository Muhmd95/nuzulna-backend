# Frontend Properties Inventory & Admin Amenities Integration Guide

This guide explains how the frontend team should build and integrate the **Landlord Property Inventory** UI, **Platform Apartments Directory**, and **Admin Amenities Catalog** with the **Nuzulna Backend** (`/api/v1/apartments/*`, `/api/v1/me/apartments`, `/api/v1/amenities/*`, and `/api/v1/admin/amenities/*`). Read alongside [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md), [Frontend_Operations_Guide.md](Frontend_Operations_Guide.md), and [openapi.yml](../openapi.yml).

---

## 1. Base URL, Auth & Role Access Matrix

| Item | Value | Notes |
| :--- | :--- | :--- |
| **API Base Prefix** | `/api/v1` | Example local base URL: `http://127.0.0.1:3000/api/v1` |
| **Swagger UI** | `/api/docs` | Available in non-production environments |
| **Auth Header** | `Authorization: Bearer <access_token>` | Required on all non-public endpoints (reuse `apiFetch` from [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md)) |
| **Multipart Uploads** | `POST /apartments/:apartmentId/photos` | Uses `multipart/form-data` (`files` field, 1–10 images). **Do not** set `Content-Type: application/json` on `FormData` requests. |

### Role & Ownership Matrix

| Role / Caller | Allowed Endpoints |
| :--- | :--- |
| **Public (no auth)** | `GET /amenities`, `GET /amenities/:amenityId` |
| **`admin`** | `POST /admin/amenities`, `PATCH /admin/amenities/:amenityId`, `DELETE /admin/amenities/:amenityId` *(served by `Admin` module)* |
| **`landlord` (owner)** | `POST /apartments`, `GET /me/apartments`, `POST /apartments/:apartmentId/photos`, `POST /apartments/:apartmentId/rooms`, `PUT /apartments/:apartmentId/amenities`, `PUT /apartments/:apartmentId/amenities/:amenityId`, `PATCH /apartments/:apartmentId/amenities/:amenityId`, `DELETE /apartments/:apartmentId/amenities/:amenityId` |
| **`landlord` (owner) or `admin`** | `PATCH /apartments/:apartmentId`, `DELETE /apartments/:apartmentId`, `PATCH /apartments/:apartmentId/rooms/:roomNumber`, `DELETE /apartments/:apartmentId/rooms/:roomNumber`, `PATCH /apartments/:apartmentId/photos/reorder`, `PATCH /apartments/:apartmentId/photos/:photoId`, `DELETE /apartments/:apartmentId/photos/:photoId` |
| **`landlord` (owner), `staff`, `moderator`, `admin`** | `GET /apartments/:apartmentId`, `GET /apartments/:apartmentId/rooms`, `GET /apartments/:apartmentId/rooms/:roomNumber`, `GET /apartments/:apartmentId/amenities`, `GET /apartments/:apartmentId/photos` |
| **`staff`, `moderator`, `admin`** | `GET /apartments` (platform-wide directory) |

---

## 2. Screens & User Flows

```mermaid
flowchart TD
    LANDLORD(["Authenticated Landlord"]) --> MY_APTS["GET /me/apartments<br/>My Apartments (keyset paginated)"]
    MY_APTS --> CREATE_APT["POST /apartments<br/>Create Apartment"]
    MY_APTS --> DETAIL["GET /apartments/:apartmentId<br/>Apartment Detail (photos, rooms, amenities)"]

    DETAIL --> EDIT_APT["PATCH /apartments/:apartmentId"]
    DETAIL --> ROOMS["Rooms Tab:<br/>POST / PATCH / DELETE .../rooms"]
    DETAIL --> AMENITIES["Amenities Tab:<br/>GET /amenities + PUT / PATCH / DELETE .../amenities"]
    DETAIL --> PHOTOS["Photos Tab:<br/>POST .../photos (multipart)<br/>PATCH .../photos/reorder"]

    ADMIN(["Authenticated Admin"]) --> CAT["Admin Amenities Catalog:<br/>POST / PATCH / DELETE /admin/amenities"]
    OPS(["Staff / Moderator / Admin"]) --> DIR["GET /apartments<br/>Platform Apartments Directory"]
```

### Key UI Screens

1. **Landlord — My Apartments (`/landlord/apartments`):**
   - Keyset-paginated list (`GET /me/apartments`) with filters (`city`, `neighborhood`, `furnished`) and **"Load More"** using `next_cursor` (`after_created_at`, `after_id`).
   - **Create / Edit Apartment Form:** `neighborhood`, `city`, `street_address`, `latitude` (`[-90, 90]`), `longitude` (`[-180, 180]`), `floor_number`, `total_area_m2`, `bedroom_count`, `bathroom_count`, `furnished`.
2. **Landlord — Apartment Detail (`/landlord/apartments/:apartmentId`):**
   - Loads `GET /apartments/:apartmentId` (returns apartment + `photos`, `rooms`, `amenities`).
   - **Private Rooms Tab:** Add room (`POST .../rooms` with `room_number`, `area_m2`, `has_private_bathroom`, `furnished`, `description`), edit, or delete. Note: `capacity` is fixed at `1` by the backend.
   - **Amenities Tab:** Search/select from `GET /amenities` and save bulk selection (`PUT .../amenities`) or adjust individual quantities (`PATCH .../amenities/:amenityId`).
   - **Photos Gallery Tab:** Upload 1–10 images (`jpeg`, `png`, `webp`, `avif`) via `multipart/form-data` (`files`, optional `caption`, `display_order`), drag-and-drop reorder (`PATCH .../photos/reorder`), edit caption/order (`PATCH .../photos/:photoId`), or delete (`DELETE .../photos/:photoId`).
3. **Staff / Moderator / Admin — Platform Directory (`/apartments`):**
   - `GET /apartments` with `landlord_id`, `city`, `neighborhood`, `furnished`, `created_from`, `created_to`, and keyset pagination.
4. **Admin — Amenities Catalog (`/admin/amenities`):**
   - CRUD over `GET /amenities`, `POST /admin/amenities`, `PATCH /admin/amenities/:amenityId`, `DELETE /admin/amenities/:amenityId`.

---

## 3. TypeScript Contracts (`properties.types.ts`)

```ts
export interface KeysetCursor {
  after_created_at: string;
  after_id: string;
}

export interface KeysetPage<T> {
  items: T[];
  next_cursor: KeysetCursor | null;
  has_more: boolean;
}

export interface AmenityItem {
  amenity_id: string;
  name: string;
  category: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateAmenityBody {
  name: string;
  category?: string;
}

export interface UpdateAmenityBody {
  name?: string;
  category?: string | null;
}

export interface ApartmentSummary {
  apartment_id: string;
  landlord_id: string;
  neighborhood: string;
  city: string;
  street_address: string;
  latitude: number;
  longitude: number;
  floor_number: number;
  total_area_m2: number;
  bedroom_count: number;
  bathroom_count: number;
  furnished: boolean;
  rating: number | null;
  created_at: string;
  updated_at: string;
}

export interface ApartmentPhotoItem {
  photo_id: string;
  apartment_id: string;
  photo_url: string;
  caption: string | null;
  display_order: number;
  created_at: string;
  updated_at: string;
}

export interface RoomItem {
  apartment_id: string;
  room_number: number;
  capacity: number;
  area_m2: number | null;
  has_private_bathroom: boolean;
  furnished: boolean;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApartmentAmenityItem {
  amenity_id: string;
  name: string;
  category: string | null;
  quantity: number;
}

export interface ApartmentAmenityResponse extends ApartmentAmenityItem {
  apartment_id: string;
}

export interface ApartmentDetail extends ApartmentSummary {
  photos: ApartmentPhotoItem[];
  rooms: RoomItem[];
  amenities: ApartmentAmenityItem[];
}

export interface CreateApartmentBody {
  neighborhood: string;
  city: string;
  street_address: string;
  latitude: number;
  longitude: number;
  floor_number: number;
  total_area_m2: number;
  bedroom_count?: number;
  bathroom_count?: number;
  furnished?: boolean;
}

export type UpdateApartmentBody = Partial<CreateApartmentBody>;

export interface CreateRoomBody {
  room_number: number;
  area_m2?: number;
  has_private_bathroom?: boolean;
  furnished?: boolean;
  description?: string;
}

export interface UpdateRoomBody {
  area_m2?: number | null;
  has_private_bathroom?: boolean;
  furnished?: boolean;
  description?: string | null;
}

export interface ReplaceApartmentAmenitiesBody {
  items: Array<{ amenity_id: string; quantity?: number }>;
}

export interface ReorderApartmentPhotosBody {
  items: Array<{ photo_id: string; display_order: number }>;
}
```

---

## 4. Complete Endpoint Reference

### Amenities Catalog
| Method | Path | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/amenities` | Public | List/search catalog amenities (`name`, `category`, keyset cursor) |
| `GET` | `/amenities/:amenityId` | Public | Get single catalog amenity |
| `POST` | `/admin/amenities` | `admin` | Create catalog amenity |
| `PATCH` | `/admin/amenities/:amenityId` | `admin` | Update catalog amenity |
| `DELETE` | `/admin/amenities/:amenityId` | `admin` | Delete catalog amenity |

### Apartments
| Method | Path | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/apartments` | `landlord` | Create apartment |
| `GET` | `/me/apartments` | `landlord` | List caller's apartments |
| `GET` | `/apartments` | `staff`, `moderator`, `admin` | Platform-wide apartments directory |
| `GET` | `/apartments/:apartmentId` | Owner or `staff`/`moderator`/`admin` | Full apartment detail (`photos`, `rooms`, `amenities`) |
| `PATCH` | `/apartments/:apartmentId` | Owner or `admin` | Update apartment fields |
| `DELETE` | `/apartments/:apartmentId` | Owner or `admin` | Delete apartment |

### Private Rooms, Amenities & Photos
| Method | Path | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/apartments/:apartmentId/rooms` | Owner or `staff`/`moderator`/`admin` | List rooms |
| `GET` | `/apartments/:apartmentId/rooms/:roomNumber` | Owner or `staff`/`moderator`/`admin` | Get room |
| `POST` | `/apartments/:apartmentId/rooms` | Owner (`landlord`) | Create room |
| `PATCH` | `/apartments/:apartmentId/rooms/:roomNumber` | Owner or `admin` | Update room |
| `DELETE` | `/apartments/:apartmentId/rooms/:roomNumber` | Owner or `admin` | Delete room |
| `GET` | `/apartments/:apartmentId/amenities` | Owner or `staff`/`moderator`/`admin` | List linked amenities |
| `PUT` | `/apartments/:apartmentId/amenities` | Owner (`landlord`) | Replace all linked amenities |
| `PUT` | `/apartments/:apartmentId/amenities/:amenityId` | Owner (`landlord`) | Upsert single amenity link |
| `PATCH` | `/apartments/:apartmentId/amenities/:amenityId` | Owner (`landlord`) | Update amenity quantity |
| `DELETE` | `/apartments/:apartmentId/amenities/:amenityId` | Owner (`landlord`) | Remove amenity link |
| `GET` | `/apartments/:apartmentId/photos` | Owner or `staff`/`moderator`/`admin` | List ordered photos |
| `POST` | `/apartments/:apartmentId/photos` | Owner (`landlord`) | Upload 1–10 photos (`multipart/form-data`) |
| `PATCH` | `/apartments/:apartmentId/photos/reorder` | Owner or `admin` | Bulk reorder photos |
| `PATCH` | `/apartments/:apartmentId/photos/:photoId` | Owner or `admin` | Update photo caption / `display_order` |
| `DELETE` | `/apartments/:apartmentId/photos/:photoId` | Owner or `admin` | Delete photo |

---

## 5. Error Handling Matrix

| HTTP | `errorCode` | Where | Frontend Action |
| :--- | :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Any | Show field-level validation errors (including invalid image type or missing `files`) |
| `403` | `INSUFFICIENT_ROLE` / `FORBIDDEN` | Protected routes | Redirect or show access-denied state |
| `404` | `AMENITY_NOT_FOUND` / `APARTMENT_NOT_FOUND` / `ROOM_NOT_FOUND` | Detail / mutate | Show not-found state and refresh list |
| `409` | `CONFLICT` | Create/Delete amenity, room, or apartment | Surface conflict message (e.g. duplicate amenity name, amenity still referenced by apartments, duplicate `room_number`) |
| `413` | `PAYLOAD_TOO_LARGE` | `POST .../photos` | Inform user that an image exceeds the max upload size |
| `422` | `BEDROOM_COUNT_BELOW_EXISTING_ROOMS` | `PATCH /apartments/:id` | Show `details.existing_rooms_count` and ask user to delete rooms first |
| `422` | `ROOM_HAS_ACTIVE_LISTING` | `DELETE .../rooms/:roomNumber` | Inform user that rooms with published/paused listings cannot be deleted |

---

## 6. Minimal TypeScript API Client (`propertiesApi`)

```ts
// Reuse `apiFetch` and `refreshAccessToken` from Frontend_Auth_Guide.md.
// For multipart uploads, do NOT set Content-Type: application/json.
export async function uploadApartmentPhotos(
  apartmentId: string,
  files: File[],
  options: { caption?: string; display_order?: number } = {},
  getToken: () => string | null,
): Promise<{ items: ApartmentPhotoItem[] }> {
  const form = new FormData();
  for (const file of files) {
    form.append('files', file);
  }
  if (options.caption !== undefined) form.append('caption', options.caption);
  if (options.display_order !== undefined) {
    form.append('display_order', String(options.display_order));
  }

  const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:3000/api/v1';
  const token = getToken();
  const res = await fetch(`${API_BASE}/apartments/${apartmentId}/photos`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  if (!res.ok) throw await res.json();
  return res.json();
}
```

---

## 7. Frontend Integration Notes & Checklist

All endpoints in this guide (**Properties Inventory**, **Admin Amenities**, **Operations**, and **Properties Verification & Listings (F5)**) are implemented and live on `trunk`. Use this checklist alongside [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md), [Frontend_Operations_Guide.md](Frontend_Operations_Guide.md), and [Properties_Verification_Flow.md](Properties_Verification_Flow.md):

### Track A — Operations Portal
- [ ] Connect Operations API calls to live `/api/v1/operations/*` endpoints.
- [ ] Verify Moderator UI does not send or expect `scope` on moderator accounts.
- [ ] Wire `staff_type` (`field` | `office`) filter and badge in `/moderator/staff` and assignment creation.
- [ ] Wire **Pending Requests** verification items to `GET /moderation/verification-requests?status=pending` + `POST /moderation/verification-requests/:requestId/assign` (keep Viewings/Rentals pending queues mocked until F7 ships).

### Track B — Admin Portal (Amenities)
- [ ] Add **Amenities Catalog** management screen under `/admin/amenities` using `GET /amenities`, `POST /admin/amenities`, `PATCH /admin/amenities/:amenityId`, and `DELETE /admin/amenities/:amenityId` (handle `409` when amenity is in use).

### Track C — Properties Inventory
- [ ] Build **My Apartments** list (`/landlord/apartments`) with `GET /me/apartments`, filters, and keyset **"Load More"** pagination.
- [ ] Build **Create / Edit Apartment** form (`POST /apartments`, `PATCH /apartments/:apartmentId`) and handle `422 BEDROOM_COUNT_BELOW_EXISTING_ROOMS`.
- [ ] Build **Private Rooms** tab (`GET/POST/PATCH/DELETE .../rooms`) and handle `422 ROOM_HAS_ACTIVE_LISTING` on delete.
- [ ] Build **Apartment Amenities** tab (`GET /amenities`, `PUT .../amenities`, `PATCH/DELETE .../amenities/:amenityId`).
- [ ] Build **Apartment Photos** gallery (`POST .../photos` multipart upload for 1–10 images, `PATCH .../photos/reorder`, `PATCH/DELETE .../photos/:photoId`).
- [ ] Build **Staff / Moderator / Admin Apartments Directory** (`GET /apartments`) with `landlord_id`, `city`, `neighborhood`, `furnished`, and date-range filters.
