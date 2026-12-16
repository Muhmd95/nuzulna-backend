# Frontend Discovery Integration Guide

This guide explains how the frontend team should integrate **Public Listing Search**, **People & Housemate Matching**, **Housing-Wanted Posts**, and **Landlord Accommodation Proposals** with the **Nuzulna Backend** (`/api/v1/discovery/*`). Read alongside [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md), [Discovery_Endpoints.md](Discovery_Endpoints.md), and [openapi.yml](../openapi.yml).

---

## 1. Base URL, Auth & Role Access Matrix

| Item | Value | Notes |
| :--- | :--- | :--- |
| **API Base Prefix** | `/api/v1` | Example local base URL: `http://127.0.0.1:3000/api/v1` |
| **Swagger UI** | `/api/docs` | Available in non-production environments |
| **Auth Header** | `Authorization: Bearer <access_token>` | Required on all non-public endpoints (reuse `apiFetch` from [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md)) |

| Feature | Endpoint(s) | Allowed Role / Auth |
| :--- | :--- | :--- |
| **Public Listing Search** | `GET /discovery/search` | **Public** (no JWT required) |
| **Housemate & People Matching** | `GET /discovery/matching` | **Any authenticated active user** |
| **Public Housing-Wanted Posts** | `GET /discovery/posts`, `GET /discovery/posts/:postId` | **Public** (`open` posts only) |
| **My Housing-Wanted Posts** | `POST /discovery/posts`, `GET /discovery/posts/me`, `GET /discovery/posts/me/:postId`, `PATCH /discovery/posts/:postId`, `PATCH /discovery/posts/:postId/status`, `DELETE /discovery/posts/:postId` | **`standard`** (owner only for read/edit/status/delete) |
| **Public Post Proposals** | `GET /discovery/posts/:postId/proposals` | **Public** (`submitted` proposals on `open` posts) |
| **Post Owner Proposals View** | `GET /discovery/posts/me/:postId/proposals` | **`standard`** (post author only; all statuses) |
| **Landlord Proposals** | `POST /discovery/proposals`, `GET /discovery/proposals/me`, `PATCH /discovery/proposals/:proposalId/withdraw` | **`landlord`** (owner of listing & proposal) |

---

## 2. User Flows & Key Rules

```mermaid
flowchart TD
    GUEST([Guest / User]) --> SEARCH["GET /discovery/search<br/>Filter published listings"]
    GUEST --> POSTS["GET /discovery/posts<br/>Browse open housing-wanted posts"]
    POSTS --> PUB_PROP["GET /discovery/posts/:postId/proposals<br/>Inspect submitted proposals + listing summaries"]

    STD(["Authenticated Standard User"]) --> MATCH["GET /discovery/matching<br/>Compatibility score & matched preferences"]
    STD --> MY_POST["POST / PATCH / DELETE /discovery/posts*<br/>Manage housing-wanted posts"]
    MY_POST --> OWNER_PROP["GET /discovery/posts/me/:postId/proposals<br/>Review submitted & withdrawn proposals"]

    LL(["Authenticated Landlord"]) --> PROP["POST /discovery/proposals<br/>Offer own published listing on open post"]
    PROP --> MY_PROP["GET /discovery/proposals/me<br/>Track or withdraw proposals"]
```

### Critical Frontend Rules
1. **ISO-8601 UTC Datetimes on Posts:** `desired_start`, `desired_end`, `expires_at`, and `desired_start_from` are **ISO-8601 UTC timestamps** (e.g. `2027-01-15T00:00:00.000Z`), not `YYYY-MM-DD` strings. Always serialize with `.toISOString()`.
2. **`POST` vs `PATCH` Nullability:**
   - On `POST /discovery/posts` and `POST /discovery/proposals`, **omit** optional fields (`neighborhood`, `budget_min`, `desired_end`, `body`, `expires_at`, `message`) rather than sending `null`.
   - On `PATCH /discovery/posts/:postId`, send `null` explicitly to clear optional fields. Note that `UpdatePostDto` uses `.strict()`, so never send unknown keys.
3. **Paired Keyset Pagination Cursors:**
   - `GET /discovery/search`: `(after_published_at, after_id)` (`limit` `1–50`, default `20`).
   - `GET /discovery/matching`: `(after_created_at, after_user_id)` (`limit` `1–50`, default `20`).
   - `GET /discovery/posts*` & `proposals*`: `(after_created_at, after_id)` (`limit` `1–50`, default `20`).
   - Always reset `next_cursor` when filters change, and always send both cursor fields together.
4. **Amenity Filter Formatting:** `GET /discovery/search` accepts `amenity_ids` either comma-separated (`?amenity_ids=1,2,3`) or repeated (`?amenity_ids=1&amenity_ids=2`), max `20` unique IDs.
5. **No Private Contact Leakage:** `search`, `matching`, `posts`, and `proposals` intentionally omit `email`, `phone_number`, `national_id`, `business_phone`, `street_address`, `latitude`, and `longitude`. Use `GET /listings/:listingId` when navigating to a full listing detail page.

---

## 3. TypeScript Contracts (`discovery.types.ts`)

```ts
export type RentalMode = 'whole' | 'rooms';
export type PaymentFrequency = 'monthly' | 'quarterly' | 'annually';
export type ListingStatus = 'published' | 'paused' | 'archived';
export type ProfileLanguage = 'english' | 'arabic';
export type HousingPostStatus = 'open' | 'fulfilled' | 'expired';
export type ProposalStatus = 'submitted' | 'withdrawn';

export interface SearchPublishedCursor {
  after_published_at: string;
  after_id: string;
}

export interface SearchListingItem {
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
    photos: Array<{
      photo_id: string;
      apartment_id: string;
      photo_url: string;
      caption: string | null;
      display_order: number;
      created_at: string;
      updated_at: string;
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

export interface MatchPersonItem {
  user_id: string;
  display_name: string;
  first_name: string | null;
  second_name: string | null;
  about: string | null;
  location: string | null;
  is_public: boolean;
  profile_picture_url: string | null;
  open_to_housemates: boolean;
  ok_with_smoking: boolean | null;
  ok_with_pets: boolean | null;
  ok_with_guests: boolean | null;
  ok_with_late_hours: boolean | null;
  workplace: string | null;
  rating_value: number | null;
  profile_languages: ProfileLanguage[];
  compatibility_score: number | null;
  matched_preferences: string[];
  created_at: string;
  updated_at: string;
}

export interface MatchPeopleResponse {
  items: MatchPersonItem[];
  next_cursor: { after_created_at: string; after_user_id: string } | null;
  has_more: boolean;
}

export interface PostAuthorSummary {
  user_id: string;
  display_name: string;
  profile_picture_url: string | null;
  rating_value: number | null;
}

export interface PostItem {
  post_id: string;
  author_user_id: string;
  title: string;
  city: string;
  neighborhood: string | null;
  desired_rental_mode: RentalMode;
  budget_min: number | null;
  budget_max: number;
  desired_start: string;
  desired_end: string | null;
  body: string | null;
  status: HousingPostStatus;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  author: PostAuthorSummary | null;
}

export interface CreatePostBody {
  title: string;
  city: string;
  neighborhood?: string;
  desired_rental_mode: RentalMode;
  budget_min?: number;
  budget_max: number;
  desired_start: string;
  desired_end?: string;
  body?: string;
  expires_at?: string;
}

export interface UpdatePostBody {
  title?: string;
  city?: string;
  neighborhood?: string | null;
  desired_rental_mode?: RentalMode;
  budget_min?: number | null;
  budget_max?: number;
  desired_start?: string;
  desired_end?: string | null;
  body?: string | null;
  expires_at?: string | null;
}

export interface ProposalListingSummary {
  listing_id: string;
  apartment_id: string;
  room_number: number | null;
  title: string;
  rental_mode: RentalMode;
  rent: number;
  deposit: number;
  payment_frequency: PaymentFrequency;
  listing_status: ListingStatus;
  city: string;
  neighborhood: string;
}

export interface ProposalItem {
  proposal_id: string;
  post_id: string;
  landlord_id: string;
  listing_id: string;
  proposed_rent: number | null;
  message: string | null;
  status: ProposalStatus;
  created_at: string;
  updated_at: string;
  listing: ProposalListingSummary | null;
}

export interface CreateProposalBody {
  post_id: string;
  listing_id: string;
  message?: string;
}
```

---

## 4. Error Handling Matrix

| HTTP | `errorCode` | Where | Frontend Action |
| :--- | :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Any | Map `details[].field` + `details[].message` to inputs (e.g. `min_rent <= max_rent`, paired cursors) |
| `403` | `POST_ACCESS_DENIED` / `LISTING_ACCESS_DENIED` / `PROPOSAL_ACCESS_DENIED` | Owner routes | Show access-denied state or redirect |
| `404` | `POST_NOT_FOUND` / `LISTING_NOT_FOUND` / `PROPOSAL_NOT_FOUND` | Detail / mutate | Close detail view and refresh list |
| `409` | `PROPOSAL_ALREADY_EXISTS` | `POST /discovery/proposals` | Inform landlord an active proposal already exists for this post + listing |
| `422` | `POST_NOT_EDITABLE` / `POST_NOT_OPEN` | `PATCH /posts/:id`, `POST /proposals` | Lock editing / proposing on non-open posts |
| `422` | `POST_FULFILLED_TERMINAL` / `INVALID_POST_STATUS_TRANSITION` | `PATCH /posts/:id/status` | Sync UI status controls with current post status |
| `422` | `LISTING_NOT_PUBLISHED` | `POST /discovery/proposals` | Prompt landlord to select a `published` listing |
| `422` | `PROPOSAL_ALREADY_WITHDRAWN` | `PATCH .../withdraw` | Refresh proposals list |

---

## 5. Minimal TypeScript API Client (`discoveryApi.ts`)

```ts
import { apiFetch } from './authClient';
import type {
  CreatePostBody,
  CreateProposalBody,
  HousingPostStatus,
  MatchPeopleResponse,
  PostItem,
  ProposalItem,
  SearchListingItem,
  SearchPublishedCursor,
  UpdatePostBody,
} from './discovery.types';

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    throw await res.json().catch(() => ({ message: res.statusText }));
  }
  return res.json() as Promise<T>;
}

function buildQuery(
  params: Record<string, string | number | boolean | string[] | undefined>,
): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length > 0) sp.set(key, value.join(','));
    } else {
      sp.set(key, String(value));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export const discoveryApi = {
  searchListings: (params: Record<string, string | number | boolean | string[] | undefined> = {}) =>
    apiFetch(`/discovery/search${buildQuery(params)}`).then((r) =>
      parseJson<{ items: SearchListingItem[]; next_cursor: SearchPublishedCursor | null; has_more: boolean }>(r),
    ),

  matchPeople: (params: Record<string, string | number | boolean | undefined> = {}) =>
    apiFetch(`/discovery/matching${buildQuery(params)}`).then((r) =>
      parseJson<MatchPeopleResponse>(r),
    ),

  listOpenPosts: (params: Record<string, string | number | undefined> = {}) =>
    apiFetch(`/discovery/posts${buildQuery(params)}`).then((r) =>
      parseJson<{ items: PostItem[]; next_cursor: { after_created_at: string; after_id: string } | null; has_more: boolean }>(r),
    ),

  createPost: (body: CreatePostBody) =>
    apiFetch('/discovery/posts', { method: 'POST', body: JSON.stringify(body) }).then((r) =>
      parseJson<PostItem>(r),
    ),

  updatePost: (postId: string, body: UpdatePostBody) =>
    apiFetch(`/discovery/posts/${postId}`, { method: 'PATCH', body: JSON.stringify(body) }).then((r) =>
      parseJson<PostItem>(r),
    ),

  updatePostStatus: (postId: string, status: HousingPostStatus) =>
    apiFetch(`/discovery/posts/${postId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }).then((r) => parseJson<PostItem>(r)),

  createProposal: (body: CreateProposalBody) =>
    apiFetch('/discovery/proposals', { method: 'POST', body: JSON.stringify(body) }).then((r) =>
      parseJson<ProposalItem>(r),
    ),

  withdrawProposal: (proposalId: string) =>
    apiFetch(`/discovery/proposals/${proposalId}/withdraw`, { method: 'PATCH' }).then((r) =>
      parseJson<ProposalItem>(r),
    ),
};
```
