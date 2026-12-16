# Frontend Properties Verification & Listings Integration Guide

This guide explains how the frontend team should build and integrate **Apartment Verification** (Landlord requests, Moderator dispatch, Field Staff inspection decisions) and **Listings Management** (Landlord publishing, pausing, archiving, Moderator oversight, and public listing detail) with the **Nuzulna Backend**. Read alongside [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md), [Frontend_Operations_Guide.md](Frontend_Operations_Guide.md), [Frontend_Properties_Inventory_Guide.md](Frontend_Properties_Inventory_Guide.md), and [openapi.yml](../openapi.yml).

---

## 1. Base URL, Auth & Role Access Matrix

| Item | Value | Notes |
| :--- | :--- | :--- |
| **API Base Prefix** | `/api/v1` | Example local base URL: `http://127.0.0.1:3000/api/v1` |
| **Swagger UI** | `/api/docs` | Available in non-production environments |
| **Auth Header** | `Authorization: Bearer <access_token>` | Required on all non-public endpoints (reuse `apiFetch` from [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md)) |

### Role & Ownership Matrix

| Role / Caller | Allowed Endpoints |
| :--- | :--- |
| **Public (no auth)** | `GET /apartments/:apartmentId/listings`, `GET /listings/:listingId` *(published listings only; public catalog search is `GET /discovery/search`)* |
| **`landlord` (owner)** | `POST /apartments/:apartmentId/verification-requests`, `POST /listings`, `GET /me/listings` |
| **`landlord` (owner) or `admin`** | `PATCH /listings/:listingId`, `DELETE /listings/:listingId` |
| **`landlord` (owner), `moderator`, `admin`** | `GET /apartments/:apartmentId/verification-requests`, `GET /verification-requests/:requestId`, `POST /verification-requests/:requestId/cancel`, `PATCH /listings/:listingId/status` |
| **`moderator`, `admin`** | `GET /moderation/verification-requests`, `POST /moderation/verification-requests/:requestId/assign`, `GET /moderation/listings` |
| **`staff`** | `GET /staff/verification-requests` *(own assigned requests only)* |
| **Assigned `staff`, `moderator`, `admin`** | `GET /staff/verification-requests/:requestId`, `POST /staff/verification-requests/:requestId/verify`, `POST /staff/verification-requests/:requestId/reject` |
| **`landlord` (owner), `staff`, `moderator`, `admin`** | `GET /apartments/:apartmentId/verifications`, `GET /apartments/:apartmentId/verifications/latest` |

---

## 2. End-to-End Verification & Listing Flows

```mermaid
flowchart TD
    L([Landlord]) --> REQ["POST /apartments/:apartmentId/verification-requests<br/>status = pending"]
    REQ -->|"Landlord / Mod cancels"| CANCEL["POST /verification-requests/:requestId/cancel<br/>status → cancelled (NO verification record)"]
    REQ -->|"Mod dispatches"| ASSIGN["POST /moderation/verification-requests/:requestId/assign<br/>Creates Operations assignment · status → assigned"]

    ASSIGN -->|"Inspection failed / pre-inspect reject"| REJECT["POST /staff/verification-requests/:requestId/reject<br/>status → cancelled + cancel_reason<br/>(NO apartment_verifications row)"]
    ASSIGN -->|"Inspection passed"| VERIFY["POST /staff/verification-requests/:requestId/verify<br/>status → completed + apartment_verifications(result='passed')"]

    VERIFY --> PUB["POST /listings<br/>rental_mode = whole | rooms · listing_status = published"]
    PUB -->|"Temporary hide"| PAUSE["PATCH /listings/:listingId/status { listing_status: 'paused' }"]
    PAUSE -->|"Resume (re-checks passed verification)"| PUB
    PUB -->|"Retire / blocked DELETE (409)"| ARCH["PATCH /listings/:listingId/status { listing_status: 'archived' }"]
    PAUSE --> ARCH
```

### Critical Business Rules for the UI
1. **Rejection Never Creates a Verification Record:** Rejecting a request (`POST /staff/verification-requests/:requestId/reject`) transitions `verification_requests.status` to `'cancelled'` with `cancel_reason` populated. Read rejected/cancelled history from `GET /apartments/:apartmentId/verification-requests`, not from `/verifications`.
2. **One Open Request per Apartment:** An apartment can have at most one `'pending'` or `'assigned'` request at a time (`409 VERIFICATION_REQUEST_ALREADY_OPEN`). Disable the "Request Verification" button while an open request exists.
3. **Publication Gate:** `POST /listings` (and resuming a `'paused'` listing back to `'published'`) requires at least one `'passed'` record in `apartment_verifications` (`GET /apartments/:apartmentId/verifications/latest` returns `200`).
4. **Immutable Listing Targets:** `apartment_id`, `rental_mode`, and `room_number` cannot be changed via `PATCH /listings/:listingId` (the schema uses `.strict()`, so sending extra/immutable fields returns `400 VALIDATION_ERROR`).
5. **Delete vs. Archive:** `DELETE /listings/:listingId` fails with `409 LISTING_HAS_CONTRACTS` if historical contracts reference the listing. Offer an **"Archive Listing"** fallback (`PATCH /listings/:listingId/status` with `{ listing_status: 'archived' }`). Note that `'archived'` is terminal.
6. **Public Listing Visibility:** `GET /apartments/:apartmentId/listings` and `GET /listings/:listingId` are `@Public()` and **always return `'published'` listings only** (even if an owner or moderator sends a Bearer token). Landlords must use `GET /me/listings`, and moderators/admins must use `GET /moderation/listings`, to view `'paused'` or `'archived'` listings.

---

## 3. TypeScript Contracts (`properties-verification-listings.types.ts`)

```ts
export type VerificationRequestStatus =
  | 'pending'
  | 'assigned'
  | 'completed'
  | 'cancelled';

export type VerificationResult = 'passed';

export type AssignmentPriority = 'low' | 'normal' | 'high' | 'urgent';

export type RentalMode = 'whole' | 'rooms';

export type PaymentFrequency = 'monthly' | 'quarterly' | 'annually';

export type ListingStatus = 'published' | 'paused' | 'archived';

export interface KeysetCursor {
  after_created_at: string;
  after_id: string;
}

export interface KeysetPage<T> {
  items: T[];
  next_cursor: KeysetCursor | null;
}

export interface ApartmentVerificationItem {
  request_id: string;
  verification_date: string;
  result: VerificationResult;
  findings: string | null;
  created_at: string;
  updated_at: string;
}

export interface VerificationRequestItem {
  request_id: string;
  apartment_id: string;
  assignment_id: string | null;
  status: VerificationRequestStatus;
  requested_date: string | null;
  notes: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  created_at: string;
  updated_at: string;
  verification: ApartmentVerificationItem | null;
}

export interface CreateVerificationRequestBody {
  requested_date?: string;
  notes?: string;
}

export interface CancelVerificationRequestBody {
  cancel_reason?: string;
}

export interface AssignVerificationBody {
  staff_id: string;
  priority?: AssignmentPriority;
  scheduled_start?: string;
  scheduled_end?: string;
  due_at?: string;
  notes?: string;
}

export interface VerifyApartmentBody {
  findings?: string;
  verification_date?: string;
}

export interface RejectVerificationRequestBody {
  reason: string;
}

export interface ListingSummary {
  listing_id: string;
  apartment_id: string;
  room_number: number | null;
  title: string;
  rental_mode: RentalMode;
  description: string;
  rent: number;
  deposit: number;
  payment_frequency: PaymentFrequency;
  rules: string | null;
  listing_status: ListingStatus;
  published_at: string | null;
  paused_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateListingBody {
  apartment_id: string;
  rental_mode: RentalMode;
  room_number?: number;
  title: string;
  description: string;
  rent: number;
  deposit: number;
  payment_frequency?: PaymentFrequency;
  rules?: string;
}

export interface UpdateListingBody {
  title?: string;
  description?: string;
  rent?: number;
  deposit?: number;
  payment_frequency?: PaymentFrequency;
  rules?: string | null;
}

export interface UpdateListingStatusBody {
  listing_status: ListingStatus;
}

export interface ListingDetailResponse extends ListingSummary {
  apartment: {
    apartment_id: string;
    neighborhood: string;
    city: string;
    floor_number: number;
    total_area_m2: number;
    bedroom_count: number;
    bathroom_count: number;
    furnished: boolean;
    rating: number | null;
    street_address: string;
    latitude: number;
    longitude: number;
    photos: Array<{
      photo_id: string;
      apartment_id: string;
      photo_url: string;
      caption: string | null;
      display_order: number;
      created_at: string;
      updated_at: string;
    }>;
    amenities: Array<{
      amenity_id: string;
      name: string;
      category: string | null;
      quantity: number;
    }>;
  };
  room: {
    apartment_id: string;
    room_number: number;
    capacity: number;
    area_m2: number | null;
    has_private_bathroom: boolean;
    furnished: boolean;
    description: string | null;
    created_at: string;
    updated_at: string;
  } | null;
}
```

---

## 4. Endpoint Reference

### 4.1 Verification Requests & Decisions

| Method | Path | Allowed Roles | Query / Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/apartments/:apartmentId/verification-requests` | `landlord` (owner) | `{ requested_date?, notes? }` | `201 VerificationRequestItem` |
| `GET` | `/apartments/:apartmentId/verification-requests` | Owner, `moderator`, `admin` | `after_created_at`, `after_id`, `limit` (`1–100`, default `25`) | `200 KeysetPage<VerificationRequestItem>` |
| `GET` | `/verification-requests/:requestId` | Owner, `moderator`, `admin` | — | `200 VerificationRequestItem` |
| `POST` | `/verification-requests/:requestId/cancel` | Owner, `moderator`, `admin` | `{ cancel_reason? }` | `200 VerificationRequestItem` |
| `GET` | `/moderation/verification-requests` | `moderator`, `admin` | `status?`, `apartment_id?`, `created_from?`, `created_to?`, cursor, `limit` | `200 KeysetPage<VerificationRequestItem>` |
| `POST` | `/moderation/verification-requests/:requestId/assign` | `moderator`, `admin` | `AssignVerificationBody` | `200 VerificationRequestItem` |
| `GET` | `/staff/verification-requests` | `staff` (assigned only) | `status?`, cursor, `limit` | `200 KeysetPage<VerificationRequestItem>` |
| `GET` | `/staff/verification-requests/:requestId` | Assigned `staff`, `moderator`, `admin` | — | `200 VerificationRequestItem` |
| `POST` | `/staff/verification-requests/:requestId/verify` | Assigned `staff`, `moderator`, `admin` | `{ findings?, verification_date? }` | `200 VerificationRequestItem` |
| `POST` | `/staff/verification-requests/:requestId/reject` | Assigned `staff`, `moderator`, `admin` | `{ reason }` (required) | `200 VerificationRequestItem` |
| `GET` | `/apartments/:apartmentId/verifications` | Owner, `staff`, `moderator`, `admin` | — | `200 { items: ApartmentVerificationItem[] }` |
| `GET` | `/apartments/:apartmentId/verifications/latest` | Owner, `staff`, `moderator`, `admin` | — | `200 ApartmentVerificationItem` |

### 4.2 Listings

| Method | Path | Allowed Roles | Query / Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/listings` | `landlord` (owner) | `CreateListingBody` | `201 ListingSummary` |
| `GET` | `/me/listings` | `landlord` | `listing_status?`, `rental_mode?`, `apartment_id?`, cursor, `limit` | `200 KeysetPage<ListingSummary>` |
| `PATCH` | `/listings/:listingId` | Owner, `admin` | `UpdateListingBody` (at least 1 mutable field) | `200 ListingSummary` |
| `PATCH` | `/listings/:listingId/status` | Owner, `moderator`, `admin` | `{ listing_status: 'published' \| 'paused' \| 'archived' }` | `200 ListingSummary` |
| `DELETE` | `/listings/:listingId` | Owner, `admin` | — | `204 No Content` |
| `GET` | `/apartments/:apartmentId/listings` | Public | `rental_mode?`, cursor, `limit` *(published only)* | `200 KeysetPage<ListingSummary>` |
| `GET` | `/listings/:listingId` | Public | — *(published only; excludes landlord contact info)* | `200 ListingDetailResponse` |
| `GET` | `/moderation/listings` | `moderator`, `admin` | `listing_status?`, `rental_mode?`, `apartment_id?`, `landlord_id?`, `created_from?`, `created_to?`, cursor, `limit` | `200 KeysetPage<ListingSummary>` |

---

## 5. Error Handling Matrix

| HTTP | `errorCode` | Where | Frontend Action |
| :--- | :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Any | Map `details[].field` + `details[].message` to form inputs |
| `400` | `ROOM_NUMBER_REQUIRED` | `POST /listings` | Highlight `room_number` when `rental_mode === 'rooms'` |
| `403` | `INSUFFICIENT_ROLE` / `FORBIDDEN` | Protected routes | Redirect or show access-denied state |
| `404` | `APARTMENT_NOT_FOUND` / `VERIFICATION_REQUEST_NOT_FOUND` / `LISTING_NOT_FOUND` | Detail / mutate | Show not-found state and refresh list |
| `409` | `VERIFICATION_REQUEST_ALREADY_OPEN` | `POST .../verification-requests` | Disable submit and show existing open request |
| `409` | `APARTMENT_ALREADY_VERIFIED` | `POST .../verify` | Refresh request detail (already completed) |
| `409` | `LISTING_ALREADY_EXISTS` | `POST /listings` | Link to the existing non-archived listing for this apartment/room |
| `409` | `LISTING_HAS_CONTRACTS` | `DELETE /listings/:listingId` | Prompt user to **Archive** the listing instead |
| `409` | `STAFF_SCHEDULE_CONFLICT` | `POST .../assign` | Highlight schedule window and open staff schedule |
| `422` | `INVALID_VERIFICATION_TRANSITION` | `cancel`, `assign`, `verify`, `reject` | Re-fetch verification request to sync latest status |
| `422` | `LISTING_APARTMENT_NOT_VERIFIED` | `POST /listings`, `PATCH .../status` (resume) | Direct landlord to request/complete apartment verification first |
| `422` | `ROOM_NOT_FOUND` | `POST /listings` (`rental_mode: 'rooms'`) | Refresh apartment rooms list |
| `422` | `LISTING_ARCHIVED` / `INVALID_LISTING_STATUS_TRANSITION` | `PATCH /listings/:id`, `PATCH .../status` | Lock edits on archived listings and refresh detail |

---

## 6. Minimal TypeScript API Client (`propertiesVerificationListingsApi.ts`)

```ts
import { apiFetch } from './authClient';
import type {
  ApartmentVerificationItem,
  AssignVerificationBody,
  CancelVerificationRequestBody,
  CreateListingBody,
  CreateVerificationRequestBody,
  KeysetPage,
  ListingDetailResponse,
  ListingSummary,
  RejectVerificationRequestBody,
  UpdateListingBody,
  UpdateListingStatusBody,
  VerificationRequestItem,
  VerifyApartmentBody,
} from './properties-verification-listings.types';

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    throw await res.json().catch(() => ({ message: res.statusText }));
  }
  return res.json() as Promise<T>;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') sp.set(key, String(value));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export const propertiesVerificationListingsApi = {
  // Verification
  requestVerification: (apartmentId: string, body: CreateVerificationRequestBody = {}) =>
    apiFetch(`/apartments/${apartmentId}/verification-requests`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<VerificationRequestItem>(r)),

  listModerationVerifications: (params: {
    status?: string;
    apartment_id?: string;
    created_from?: string;
    created_to?: string;
    after_created_at?: string;
    after_id?: string;
    limit?: number;
  } = {}) =>
    apiFetch(`/moderation/verification-requests${buildQuery(params)}`).then((r) =>
      parseJson<KeysetPage<VerificationRequestItem>>(r),
    ),

  assignVerification: (requestId: string, body: AssignVerificationBody) =>
    apiFetch(`/moderation/verification-requests/${requestId}/assign`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<VerificationRequestItem>(r)),

  cancelVerification: (requestId: string, body: CancelVerificationRequestBody = {}) =>
    apiFetch(`/verification-requests/${requestId}/cancel`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<VerificationRequestItem>(r)),

  verifyApartment: (requestId: string, body: VerifyApartmentBody = {}) =>
    apiFetch(`/staff/verification-requests/${requestId}/verify`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<VerificationRequestItem>(r)),

  rejectVerification: (requestId: string, body: RejectVerificationRequestBody) =>
    apiFetch(`/staff/verification-requests/${requestId}/reject`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<VerificationRequestItem>(r)),

  getLatestVerification: (apartmentId: string) =>
    apiFetch(`/apartments/${apartmentId}/verifications/latest`).then((r) =>
      parseJson<ApartmentVerificationItem>(r),
    ),

  // Listings
  createListing: (body: CreateListingBody) =>
    apiFetch('/listings', { method: 'POST', body: JSON.stringify(body) }).then((r) =>
      parseJson<ListingSummary>(r),
    ),

  listMyListings: (params: {
    listing_status?: string;
    rental_mode?: string;
    apartment_id?: string;
    after_created_at?: string;
    after_id?: string;
    limit?: number;
  } = {}) =>
    apiFetch(`/me/listings${buildQuery(params)}`).then((r) =>
      parseJson<KeysetPage<ListingSummary>>(r),
    ),

  getPublicListing: (listingId: string) =>
    apiFetch(`/listings/${listingId}`).then((r) => parseJson<ListingDetailResponse>(r)),

  updateListing: (listingId: string, body: UpdateListingBody) =>
    apiFetch(`/listings/${listingId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }).then((r) => parseJson<ListingSummary>(r)),

  updateListingStatus: (listingId: string, body: UpdateListingStatusBody) =>
    apiFetch(`/listings/${listingId}/status`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }).then((r) => parseJson<ListingSummary>(r)),

  deleteListing: async (listingId: string): Promise<void> => {
    const res = await apiFetch(`/listings/${listingId}`, { method: 'DELETE' });
    if (!res.ok) throw await res.json().catch(() => ({ message: res.statusText }));
  },
};
```
