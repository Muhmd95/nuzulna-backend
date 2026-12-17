# Frontend Admin Portal Integration Guide

This guide explains how the frontend team should build and integrate the **Admin Portal** (`/admin/*`) with the **Nuzulna Backend**. Read alongside [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md), [Frontend_Properties_Inventory_Guide.md](Frontend_Properties_Inventory_Guide.md), and [openapi.yml](../openapi.yml).

---

## 1. Base URL, Auth & Access Scope

| Item | Value | Notes |
| :--- | :--- | :--- |
| **API Base Prefix** | `/api/v1` | Example local base URL: `http://127.0.0.1:3000/api/v1` |
| **Swagger UI** | `/api/docs` | Available in non-production environments |
| **Auth Header** | `Authorization: Bearer <access_token>` | Required on **every** `/admin/*` endpoint (reuse `apiFetch` from [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md)) |
| **Required Role** | `admin` | Enforced at controller level (`RolesGuard` verifies active `admin` row live in PostgreSQL) |

> [!IMPORTANT]
> **Admin vs. Moderator Boundaries:**
> - `GET /api/v1/admin/staff` (which exposes `salary`, `hire_date`, and `national_id`) is **`admin`-only**. Moderators use `GET /api/v1/operations/staff`.
> - Admins manage users, staff, moderators, super-admins, and the amenities catalog; admins do **not** create or mutate Operations assignments (that belongs to `moderator` in [Frontend_Operations_Guide.md](Frontend_Operations_Guide.md)).

---

## 2. Admin Portal Sections

1. **Users Management (`/admin/users`):**
   - Keyset-paginated list (`after_created_at`, `after_id`, `limit` `1–50`, default `20`) with `search`, `role_type`, `account_status`, `is_locked` filters.
   - Edit core fields (`user_name`, `email`, `national_id` — note `phone_number` is managed on profiles, not here).
   - Change `account_status` (`pending_verification`, `incomplete_profile`, `active`, `suspended`, `deactivated`), clear failed-login lockouts (`DELETE /admin/users/:userId/lockout`), or hard-delete eligible users.
2. **Staff HR & Provisioning (`/admin/staff`):**
   - Provision active staff end-to-end (`staff_type: "field" | "office"`, `job_title`, `salary`, `hire_date` `YYYY-MM-DD`, `working_hours` `1–168`, `status`).
   - List with `status`, `staff_type`, `search`, `min_salary`, `max_salary`, and live assignment counters (`active_assignments_count`, `total_completed_count`, `total_declined_count`).
   - Update staff details or soft-offboard (`DELETE /admin/staff/:staffId` sets `status = 'inactive'` and revokes active sessions).
3. **Moderators (`/admin/moderators`):**
   - Provision active moderators end-to-end with the 5 boolean permission flags: `can_assign_staff`, `can_verify_apartments`, `can_moderate_reviews`, `can_moderate_listings`, `can_manage_users`.
   - Note: `scope` and `can_verify_students` were removed — do not send or render them.
   - Revoke moderator role (`DELETE /admin/moderators/:moderatorId` reverts user to `standard` and revokes active sessions).
4. **Super-Admins (`/admin/admins`):**
   - Provision active super-admins, list super-admins, and demote an admin to `standard` (`DELETE /admin/admins/:adminId`, blocked for self or last active admin).
5. **Amenities Catalog (`/admin/amenities`):**
   - Create, update, and delete catalog amenities (paired with public `GET /amenities` in [Frontend_Properties_Inventory_Guide.md](Frontend_Properties_Inventory_Guide.md)).

---

## 3. TypeScript Contracts (`admin.types.ts`)

```ts
export type UserRoleType = 'standard' | 'landlord' | 'staff' | 'moderator' | 'admin';
export type AccountStatus =
  | 'pending_verification'
  | 'incomplete_profile'
  | 'active'
  | 'suspended'
  | 'deactivated';
export type GenderType = 'male' | 'female';
export type StaffStatus = 'active' | 'on_leave' | 'inactive';
export type StaffType = 'field' | 'office';

export interface AdminKeysetCursor {
  after_created_at: string;
  after_id: string;
}

export interface AdminKeysetPage<T> {
  items: T[];
  next_cursor: AdminKeysetCursor | null;
  has_more: boolean;
}

export interface AdminUserItem {
  user_id: string;
  user_name: string;
  email: string;
  email_verified_at: string | null;
  national_id: string;
  gender: GenderType | null;
  birth_date: string | null;
  role_type: UserRoleType;
  account_status: AccountStatus;
  failed_attempts: number;
  locked_until: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminUpdateUserBody {
  user_name?: string;
  email?: string;
  national_id?: string;
}

export interface AdminStaffOverviewItem {
  staff_id: string;
  user_name: string;
  email: string;
  account_status: AccountStatus;
  job_title: string;
  salary: number;
  hire_date: string;
  working_hours: number;
  status: StaffStatus;
  staff_type: StaffType;
  created_at: string;
  updated_at: string;
  phone_number: string | null;
  national_id: string;
  display_name: string | null;
  active_assignments_count: number;
  total_completed_count: number;
  total_declined_count: number;
}

export interface CreateStaffBody {
  user_name: string;
  email: string;
  password: string;
  national_id: string;
  job_title: string;
  salary: number;
  hire_date: string; // YYYY-MM-DD
  working_hours: number; // 1-168
  status?: StaffStatus;
  staff_type?: StaffType;
}

export interface UpdateStaffBody {
  job_title?: string;
  salary?: number;
  working_hours?: number;
  status?: StaffStatus;
  staff_type?: StaffType;
}

export interface AdminModeratorItem {
  moderator_id: string;
  user_name: string;
  email: string;
  account_status: AccountStatus;
  can_assign_staff: boolean;
  can_verify_apartments: boolean;
  can_moderate_reviews: boolean;
  can_moderate_listings: boolean;
  can_manage_users: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateModeratorBody {
  user_name: string;
  email: string;
  password: string;
  national_id: string;
  can_assign_staff?: boolean;
  can_verify_apartments?: boolean;
  can_moderate_reviews?: boolean;
  can_moderate_listings?: boolean;
  can_manage_users?: boolean;
}

export interface UpdateModeratorBody {
  can_assign_staff?: boolean;
  can_verify_apartments?: boolean;
  can_moderate_reviews?: boolean;
  can_moderate_listings?: boolean;
  can_manage_users?: boolean;
}

export interface AdminAccountItem {
  admin_id: string;
  user_name: string;
  email: string;
  account_status: AccountStatus;
  created_at: string;
  updated_at: string;
}

export interface CreateAdminBody {
  user_name: string;
  email: string;
  password: string;
  national_id: string;
}
```

---

## 4. Complete Endpoint Reference (`/api/v1/admin/*`)

| Method | Path | Query / Body | Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/admin/users` | `search?`, `role_type?`, `account_status?`, `is_locked?`, `after_created_at?`, `after_id?`, `limit?` (`1–50`) | `200 AdminKeysetPage<AdminUserItem>` |
| `GET` | `/admin/users/:userId` | — | `200 AdminUserItem` |
| `PATCH` | `/admin/users/:userId` | `AdminUpdateUserBody` (at least 1 field) | `200 AdminUserItem` |
| `PATCH` | `/admin/users/:userId/status` | `{ account_status: AccountStatus }` | `200 AdminUserItem` |
| `DELETE` | `/admin/users/:userId` | — | `204 No Content` |
| `DELETE` | `/admin/users/:userId/lockout` | — | `204 No Content` |
| `POST` | `/admin/staff` | `CreateStaffBody` | `201 StaffResponseDto` |
| `GET` | `/admin/staff` | `status?`, `staff_type?`, `search?`, `min_salary?`, `max_salary?`, cursor, `limit?` | `200 AdminKeysetPage<AdminStaffOverviewItem>` |
| `PATCH` | `/admin/staff/:staffId` | `UpdateStaffBody` (at least 1 field) | `200 StaffResponseDto` |
| `DELETE` | `/admin/staff/:staffId` | — *(soft-offboards `status = 'inactive'`)* | `204 No Content` |
| `POST` | `/admin/moderators` | `CreateModeratorBody` | `201 AdminModeratorItem` |
| `GET` | `/admin/moderators` | `account_status?`, `search?`, cursor, `limit?` | `200 AdminKeysetPage<AdminModeratorItem>` |
| `PATCH` | `/admin/moderators/:moderatorId` | `UpdateModeratorBody` (at least 1 flag) | `200 AdminModeratorItem` |
| `DELETE` | `/admin/moderators/:moderatorId` | — *(reverts role to `standard`)* | `204 No Content` |
| `POST` | `/admin/admins` | `CreateAdminBody` | `201 AdminAccountItem` |
| `GET` | `/admin/admins` | `account_status?`, `search?`, cursor, `limit?` | `200 AdminKeysetPage<AdminAccountItem>` |
| `DELETE` | `/admin/admins/:adminId` | — *(demotes to `standard`)* | `204 No Content` |
| `POST` | `/admin/amenities` | `{ name, category? }` | `201 AmenityItem` |
| `PATCH` | `/admin/amenities/:amenityId` | `{ name?, category? }` | `200 AmenityItem` |
| `DELETE` | `/admin/amenities/:amenityId` | — | `204 No Content` |
| `GET` | `/admin/dashboard/stats` | — | `200 AdminDashboardStatsResponse` |
| `GET` | `/admin/reports/properties-by-city` | `sort_by?`, `sort_dir?` (`asc` \| `desc`), `limit?` (`1–50`) | `200 PropertiesByCityReportResponse` |
| `GET` | `/admin/reports/staff-performance` | `staff_type?` (`field` \| `office`), `sort_by?`, `sort_dir?`, `limit?` (`1–50`) | `200 StaffPerformanceReportResponse` |
| `GET` | `/admin/reports/landlord-revenue` | `owner_type?` (`individual` \| `agency`), `sort_by?`, `sort_dir?`, `limit?` (`1–50`) | `200 LandlordRevenueReportResponse` |

---

## 5. Error Handling Matrix

| HTTP | `errorCode` | Frontend Action |
| :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Map `details[].field` + `details[].message` to form inputs (e.g. `min_salary <= max_salary`, `working_hours` `1–168`) |
| `403` | `INSUFFICIENT_ROLE` / `ACCOUNT_UNAVAILABLE` | Redirect non-admins away from `/admin/*` |
| `404` | `USER_NOT_FOUND` / `ADMIN_NOT_FOUND` / `AMENITY_NOT_FOUND` | Close drawer and refresh table |
| `409` | `EMAIL_ALREADY_EXISTS` / `USERNAME_ALREADY_EXISTS` / `NATIONAL_ID_ALREADY_EXISTS` | Highlight matching field (`details.field`) |
| `409` | `CANNOT_RESTRICT_OWN_ADMIN_ACCOUNT` / `CANNOT_DELETE_OWN_ADMIN_ACCOUNT` | Disable self-suspend / self-delete / self-demote actions in UI |
| `409` | `CONFLICT` | Surface conflict message (e.g. last active admin, user has restricting contracts/assignments, duplicate amenity name, or amenity still referenced by apartments) |

---

## 6. Minimal TypeScript API Client (`adminApi.ts`)

```ts
import { apiFetch } from './authClient';
import type {
  AccountStatus,
  AdminAccountItem,
  AdminKeysetPage,
  AdminModeratorItem,
  AdminStaffOverviewItem,
  AdminUpdateUserBody,
  AdminUserItem,
  CreateAdminBody,
  CreateModeratorBody,
  CreateStaffBody,
  UpdateModeratorBody,
  UpdateStaffBody,
} from './admin.types';

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    throw await res.json().catch(() => ({ message: res.statusText }));
  }
  return res.json() as Promise<T>;
}

async function ensureOk(res: Response): Promise<void> {
  if (!res.ok) {
    throw await res.json().catch(() => ({ message: res.statusText }));
  }
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') sp.set(key, String(value));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export const adminApi = {
  listUsers: (params: Record<string, string | number | boolean | undefined> = {}) =>
    apiFetch(`/admin/users${buildQuery(params)}`).then((r) =>
      parseJson<AdminKeysetPage<AdminUserItem>>(r),
    ),

  updateUser: (userId: string, body: AdminUpdateUserBody) =>
    apiFetch(`/admin/users/${userId}`, { method: 'PATCH', body: JSON.stringify(body) }).then((r) =>
      parseJson<AdminUserItem>(r),
    ),

  updateUserStatus: (userId: string, account_status: AccountStatus) =>
    apiFetch(`/admin/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ account_status }),
    }).then((r) => parseJson<AdminUserItem>(r)),

  clearUserLockout: (userId: string) =>
    apiFetch(`/admin/users/${userId}/lockout`, { method: 'DELETE' }).then(ensureOk),

  deleteUser: (userId: string) =>
    apiFetch(`/admin/users/${userId}`, { method: 'DELETE' }).then(ensureOk),

  listStaff: (params: Record<string, string | number | undefined> = {}) =>
    apiFetch(`/admin/staff${buildQuery(params)}`).then((r) =>
      parseJson<AdminKeysetPage<AdminStaffOverviewItem>>(r),
    ),

  createStaff: (body: CreateStaffBody) =>
    apiFetch('/admin/staff', { method: 'POST', body: JSON.stringify(body) }).then((r) =>
      parseJson<AdminStaffOverviewItem>(r),
    ),

  updateStaff: (staffId: string, body: UpdateStaffBody) =>
    apiFetch(`/admin/staff/${staffId}`, { method: 'PATCH', body: JSON.stringify(body) }).then(
      (r) => parseJson<AdminStaffOverviewItem>(r),
    ),

  offboardStaff: (staffId: string) =>
    apiFetch(`/admin/staff/${staffId}`, { method: 'DELETE' }).then(ensureOk),

  listModerators: (params: Record<string, string | number | undefined> = {}) =>
    apiFetch(`/admin/moderators${buildQuery(params)}`).then((r) =>
      parseJson<AdminKeysetPage<AdminModeratorItem>>(r),
    ),

  createModerator: (body: CreateModeratorBody) =>
    apiFetch('/admin/moderators', { method: 'POST', body: JSON.stringify(body) }).then((r) =>
      parseJson<AdminModeratorItem>(r),
    ),

  updateModerator: (moderatorId: string, body: UpdateModeratorBody) =>
    apiFetch(`/admin/moderators/${moderatorId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }).then((r) => parseJson<AdminModeratorItem>(r)),

  revokeModerator: (moderatorId: string) =>
    apiFetch(`/admin/moderators/${moderatorId}`, { method: 'DELETE' }).then(ensureOk),

  listAdmins: (params: Record<string, string | number | undefined> = {}) =>
    apiFetch(`/admin/admins${buildQuery(params)}`).then((r) =>
      parseJson<AdminKeysetPage<AdminAccountItem>>(r),
    ),

  createAdmin: (body: CreateAdminBody) =>
    apiFetch('/admin/admins', { method: 'POST', body: JSON.stringify(body) }).then((r) =>
      parseJson<AdminAccountItem>(r),
    ),

  demoteAdmin: (adminId: string) =>
    apiFetch(`/admin/admins/${adminId}`, { method: 'DELETE' }).then(ensureOk),
};
```
