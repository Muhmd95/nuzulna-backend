# Frontend Operations & Moderator Portal Integration Guide

This guide explains how the frontend team should build and integrate the **Moderator Portal** and **Staff Work Queue** UI with the **Nuzulna Backend** Operations API (`/api/v1/operations/*`). Read alongside [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md) and [Operations_Design.md](Operations_Design.md).

---

## 1. Base URL, Auth & Role-Based Routing

| Item | Value | Notes |
| :--- | :--- | :--- |
| **API Base Prefix** | `/api/v1` | Example local base URL: `http://127.0.0.1:3000/api/v1` |
| **Swagger UI** | `/api/docs` | Available in non-production environments |
| **Auth Header** | `Authorization: Bearer <access_token>` | Required on **every** `/operations/*` endpoint |
| **Cookie Credentials** | Not required | Operations endpoints are pure Bearer JWT calls (reuse `apiFetch` from [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md)) |

> [!IMPORTANT]
> **Always reuse `apiFetch` (with single-flight `401` refresh) from [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md).**
> Do not store `access_token` in `localStorage`. On app boot, silent login via `POST /auth/refresh` populates `user.role_type` in memory so your router can send the user to the right portal.

### Post-Login Role Routing

| `user.role_type` | Default Landing Route | Access Scope |
| :--- | :--- | :--- |
| `moderator` | `/moderator` | Moderator Portal (Dashboard, Assignments, Staff Directory & Schedules — full operational access) |
| `staff` | `/staff` | Staff Work Queue (`/operations/me/assignments` + lifecycle actions) |
| `admin` | `/admin` | Admin Portal (user/HR management only — does not manage Operations assignments) |

### Moderator Portal Boot Sequence

Once a `moderator` signs in (or completes silent refresh on reload):
1. Call `GET /api/v1/operations/dashboard` to populate the **Active Tasks** and **Active Staff** dashboard sections (no separate moderator-config call needed — moderators have full operational access across all concern types).

---

## 2. Portal Screens & User Flows

```mermaid
flowchart TD
    BOOT(["Authenticated Moderator"]) --> DASH["GET /operations/dashboard<br/>Max 3 Active Tasks + Max 3 Active Staff"]

    DASH -->|"View All Active Tasks"| LIST["GET /operations/assignments?mine=true&active=true"]
    DASH -->|"View All Active Staff"| STAFF["GET /operations/staff?status=active"]
    DASH -->|"New Assignment"| PICK["GET /operations/staff?concern_code=...<br/>Auto-filtered to Field or Office"]
    PICK --> CREATE["POST /operations/assignments"]

    LIST --> DETAIL["GET /operations/assignments/:id<br/>+ GET .../events (Audit Timeline)"]
    DETAIL --> EDIT["PATCH /operations/assignments/:id<br/>(requires row_version)"]
    DETAIL --> REASSIGN["POST .../reassign<br/>(requires row_version)"]
    DETAIL --> CANCEL["POST .../cancel<br/>(requires row_version)"]

    STAFF --> SCHED["GET /operations/staff/:staffId/schedule<br/>Calendar slots"]

    STAFF_USER(["Authenticated Staff"]) --> QUEUE["GET /operations/me/assignments"]
    QUEUE -->|"assigned"| ACC_DEC["Accept / Decline"]
    QUEUE -->|"accepted"| START["Start / No-Show"]
    QUEUE -->|"in_progress"| DONE["Complete / No-Show"]
```

### 2.1 Moderator Dashboard (`/moderator`)

Keep the landing dashboard focused on **3 simple overview sections**. Every section shows a **total count**, **at most 3 preview items**, and a **"View All"** button leading to the full paginated view:

| Section | Data Source | Preview Rule | "View All" Target |
| :--- | :--- | :--- | :--- |
| **1. Pending Requests** | Domain modules (`properties` live; `viewings`, `rentals` pending) | Latest **max 3** unassigned requests + quick **Assign** button | `GET /moderation/verification-requests?status=pending` (live); mock/placeholder for Viewings & Rentals until F7 ships |
| **2. Active Tasks** | `GET /operations/dashboard` (`active_tasks_*`) | Latest **max 3** open assignments created by this moderator (`assigned`, `accepted`, `in_progress`) that staff have not completed yet | `/moderator/assignments?mine=true&active=true` (`GET /operations/assignments?mine=true&active=true`) |
| **3. Active Staff** | `GET /operations/dashboard` (`active_staff_*`) | **Max 3** active staff ordered by lowest active workload (`active_assignments_count ASC`), plus `total` / `field` / `office` counts | `/moderator/staff?status=active` (`GET /operations/staff?status=active`) |

### 2.2 Assignments List & Detail Drawer (`/moderator/assignments`)

- **Filter Bar:** `concern_code`, `work_status`, `priority`, `staff_id`, `mine` (toggle: *"Created by me"*), `active` (toggle: *"Open tasks only"*), `needs_reassign` (toggle: *"Declined / No-show"*), `scheduled_from`, `scheduled_to`.
- **Pagination:** Infinite scroll or **"Load More"** button using `next_cursor` (`after_created_at`, `after_assignment_id`) when `has_more === true`.
- **Detail Drawer / Page:**
  - Displays assignment metadata, assignee info, timestamps, and `row_version`.
  - **Actions (when not terminal):**
    - **Edit / Reschedule:** `PATCH /operations/assignments/:assignmentId`
    - **Reassign:** `POST /operations/assignments/:assignmentId/reassign`
    - **Cancel:** `POST /operations/assignments/:assignmentId/cancel` (requires `closure_reason`)
  - **Audit Timeline Tab:** Loads `GET /operations/assignments/:assignmentId/events` to show every lifecycle event with `actor_user_id` and `actor_name`.

### 2.3 Staff Directory & Schedule (`/moderator/staff`, `/moderator/staff/:staffId/schedule`)

- **Directory Table:** Lists staff from `GET /operations/staff` with `staff_type` badge (`Field` vs `Office`), `job_title`, `working_hours`, `active_assignments_count`, `in_progress_count`, and `completed_today_count`.
- **No HR Columns:** Do not render `salary`, `hire_date`, or `national_id` in the Moderator UI — they are excluded from the Operations API by design.
- **Availability Check & Calendar:** Passing `available_start` and `available_end` highlights whether each staff member has conflicting slots. Clicking **View Schedule** opens `GET /operations/staff/:staffId/schedule?from=...&to=...`.

### 2.4 Staff Work Queue (`/staff`)

- **My Queue:** Calls `GET /operations/me/assignments` (supports `work_status`, `priority`, `concern_code`, `active`, `scheduled_from`, `scheduled_to`) with tabs such as **All**, **Open** (`active=true`), and **Closed** (`completed`, `cancelled`, `declined`, `no_show`).
- **Staff Dashboard & Schedule:** Boot the Staff Portal with `GET /operations/me/dashboard` (returns `staff` summary, `counts`, `pending_acceptance_preview`, and `upcoming_schedule_preview`) and load the staff calendar via `GET /operations/me/schedule?from=...&to=...` (`GET /operations/staff/:staffId/schedule` is moderator-only; `GET /operations/staff/:staffId` gives moderators a single staff card).
- **Action Button Visibility Matrix:** Render action buttons strictly according to `work_status`:

| Current `work_status` | Visible Action Buttons | Modal / Input Required |
| :--- | :--- | :--- |
| `assigned` | **Accept**, **Decline** | **Decline** requires `closure_reason` |
| `accepted` | **Start Work**, **Mark No-Show** | **Mark No-Show** requires `closure_reason` (`outcome_summary` optional) |
| `in_progress` | **Complete**, **Mark No-Show** | **Complete** requires `outcome_summary`; **Mark No-Show** requires `closure_reason` |
| `completed`, `cancelled`, `declined`, `no_show` | *(None — read-only badge)* | Terminal or awaiting moderator reassignment |

---

## 3. TypeScript Contracts (`operations.types.ts`)

Copy these types directly into your frontend codebase:

```ts
export type ConcernCode =
  | 'verification'
  | 'viewing'
  | 'application'
  | 'extension'
  | 'maintenance'
  | 'conversation';

export type StaffType = 'field' | 'office';

export type StaffStatus = 'active' | 'on_leave' | 'inactive';

export type AccountStatus =
  | 'pending_verification'
  | 'incomplete_profile'
  | 'active'
  | 'suspended'
  | 'deactivated';

export type AssignmentWorkStatus =
  | 'assigned'
  | 'accepted'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'declined'
  | 'no_show';

export type AssignmentPriority = 'low' | 'normal' | 'high' | 'urgent';

export type AssignmentEventType =
  | 'created'
  | 'reassigned'
  | 'accepted'
  | 'started'
  | 'completed'
  | 'cancelled'
  | 'declined'
  | 'no_show';

/** Client-side helper matching backend specialization validation. */
export const CONCERN_TO_STAFF_TYPE: Record<ConcernCode, StaffType> = {
  verification: 'field',
  viewing: 'field',
  maintenance: 'field',
  application: 'office',
  extension: 'office',
  conversation: 'office',
};

export interface DashboardActiveTaskPreview {
  assignment_id: string;
  concern_code: ConcernCode;
  work_status: 'assigned' | 'accepted' | 'in_progress';
  priority: AssignmentPriority;
  staff_id: string;
  staff_name: string;
  staff_type: StaffType;
  scheduled_start: string | null;
  due_at: string | null;
  created_at: string;
}

export interface DashboardActiveStaffPreview {
  staff_id: string;
  user_name: string;
  display_name: string | null;
  job_title: string;
  staff_type: StaffType;
  working_hours: number;
  active_assignments_count: number;
  in_progress_count: number;
}

export interface ModeratorDashboardResponse {
  active_tasks_count: number;
  active_tasks_preview: DashboardActiveTaskPreview[];
  active_staff_counts: {
    total: number;
    field: number;
    office: number;
  };
  active_staff_preview: DashboardActiveStaffPreview[];
}

export interface StaffDirectoryItem {
  staff_id: string;
  user_name: string;
  email: string;
  phone_number: string | null;
  display_name: string | null;
  profile_picture_url: string | null;
  job_title: string;
  staff_type: StaffType;
  working_hours: number;
  staff_status: StaffStatus;
  account_status: AccountStatus;
  active_assignments_count: number;
  in_progress_count: number;
  completed_today_count: number;
  is_available_in_window?: boolean;
  conflicting_slots_count?: number;
}

export interface StaffScheduleSlot {
  assignment_id: string;
  concern_code: ConcernCode;
  work_status: AssignmentWorkStatus;
  priority: AssignmentPriority;
  scheduled_start: string;
  scheduled_end: string;
}

export interface StaffScheduleResponse {
  staff: {
    staff_id: string;
    display_name: string | null;
    user_name: string;
    staff_type: StaffType;
    working_hours: number;
    staff_status: StaffStatus;
  };
  from: string;
  to: string;
  slots: StaffScheduleSlot[];
}

export interface StaffDashboardResponse {
  staff: {
    staff_id: string;
    user_name: string;
    display_name: string | null;
    job_title: string;
    staff_type: StaffType;
    working_hours: number;
    staff_status: StaffStatus;
  };
  counts: {
    assigned: number;
    accepted: number;
    in_progress: number;
    completed_today: number;
  };
  pending_acceptance_preview: AssignmentItem[];
  upcoming_schedule_preview: AssignmentItem[];
}

export interface AssignmentItem {
  assignment_id: string;
  concern_code: ConcernCode;
  work_status: AssignmentWorkStatus;
  priority: AssignmentPriority;
  staff_id: string;
  staff_name: string;
  staff_type: StaffType;
  assigned_by_mod_id: string | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  due_at: string | null;
  assigned_at: string;
  accepted_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  closed_at: string | null;
  closure_reason: string | null;
  notes: string | null;
  outcome_summary: string | null;
  row_version: number;
  created_at: string;
  updated_at: string;
}

export interface AssignmentEventItem {
  event_id: string;
  assignment_id: string;
  event_type: AssignmentEventType;
  from_status: AssignmentWorkStatus | null;
  to_status: AssignmentWorkStatus | null;
  from_staff_id: string | null;
  to_staff_id: string | null;
  actor_user_id: string | null;
  actor_name: string | null;
  note: string | null;
  occurred_at: string;
}

export interface AssignmentDetailResponse extends AssignmentItem {
  latest_event: AssignmentEventItem | null;
}

export interface AssignmentKeysetCursor {
  after_created_at: string;
  after_assignment_id: string;
}

export interface EventKeysetCursor {
  after_occurred_at: string;
  after_event_id: string;
}

export interface StaffKeysetCursor {
  after_created_at: string;
  after_staff_id: string;
}

export interface KeysetPage<TItem, TCursor> {
  items: TItem[];
  next_cursor: TCursor | null;
  has_more: boolean;
}

export interface CreateAssignmentBody {
  staff_id: string;
  concern_code: ConcernCode;
  priority?: AssignmentPriority;
  scheduled_start?: string;
  scheduled_end?: string;
  due_at?: string;
  notes?: string;
}

export interface UpdateAssignmentBody {
  row_version: number;
  priority?: AssignmentPriority;
  scheduled_start?: string | null;
  scheduled_end?: string | null;
  due_at?: string | null;
  notes?: string | null;
}

export interface ReassignAssignmentBody {
  to_staff_id: string;
  reason: string;
  row_version: number;
  scheduled_start?: string | null;
  scheduled_end?: string | null;
  due_at?: string | null;
}

export interface CancelAssignmentBody {
  closure_reason: string;
  row_version: number;
}

export interface StaffVersionOnlyBody {
  row_version: number;
}

export interface StaffReasonBody {
  row_version: number;
  closure_reason: string;
}

export interface StaffCompleteBody {
  row_version: number;
  outcome_summary: string;
}

export interface StaffNoShowBody {
  row_version: number;
  closure_reason: string;
  outcome_summary?: string;
}
```

---

## 4. Endpoint Integration Reference

### 4.1 `GET /api/v1/operations/dashboard`
Returns the Moderator Dashboard overview: count + max 3 active tasks (owned by the current moderator and not yet completed) and count + max 3 active staff.

- **Allowed roles:** `moderator`
- **Response (`200 OK`):**
  ```json
  {
    "active_tasks_count": 9,
    "active_tasks_preview": [
      {
        "assignment_id": "45",
        "concern_code": "verification",
        "work_status": "assigned",
        "priority": "high",
        "staff_id": "18",
        "staff_name": "Karim Hassan",
        "staff_type": "field",
        "scheduled_start": "2026-12-11T10:00:00.000Z",
        "due_at": "2026-12-11T14:00:00.000Z",
        "created_at": "2026-12-10T18:45:00.000Z"
      }
    ],
    "active_staff_counts": {
      "total": 6,
      "field": 4,
      "office": 2
    },
    "active_staff_preview": [
      {
        "staff_id": "18",
        "user_name": "karim_h",
        "display_name": "Karim Hassan",
        "job_title": "Field Inspector",
        "staff_type": "field",
        "working_hours": 40,
        "active_assignments_count": 1,
        "in_progress_count": 0
      }
    ]
  }
  ```

---

### 4.2 `GET /api/v1/operations/staff`
Lists staff for dispatch and directory views (backed by `v_moderator_staff_directory`).

- **Allowed roles:** `moderator`
- **Query Params:**
  - `status`: `"active" | "on_leave" | "inactive"` (defaults to `"active"`)
  - `staff_type`: `"field" | "office"` (optional)
  - `concern_code`: `ConcernCode` (optional — auto-filters to matching `staff_type`)
  - `search`: `string` (matches `user_name`, `display_name`, `job_title`)
  - `available_start` & `available_end`: paired ISO UTC strings (optional — computes `is_available_in_window` and `conflicting_slots_count`)
  - `after_created_at` & `after_staff_id` (paired keyset cursor for `(created_at DESC, staff_id DESC)`), `limit` (`1–100`, default `20`)
- **Response (`200 OK`):**
  ```json
  {
    "items": [
      {
        "staff_id": "18",
        "user_name": "karim_h",
        "email": "karim@nuzulna.com",
        "phone_number": "+201001234567",
        "display_name": "Karim Hassan",
        "profile_picture_url": null,
        "job_title": "Field Inspector",
        "staff_type": "field",
        "working_hours": 40,
        "staff_status": "active",
        "account_status": "active",
        "active_assignments_count": 1,
        "in_progress_count": 0,
        "completed_today_count": 2,
        "is_available_in_window": true,
        "conflicting_slots_count": 0
      }
    ],
    "next_cursor": null,
    "has_more": false
  }
  ```

---

### 4.3 `GET /api/v1/operations/staff/:staffId/schedule`
Returns a staff member's scheduled assignment slots inside a `[from, to]` window.

- **Allowed roles:** `moderator` (staff must use `GET /api/v1/operations/me/schedule`)
- **Query Params (required):** `from` (ISO UTC), `to` (ISO UTC, `to > from`)
- **Response (`200 OK`):**
  ```json
  {
    "staff": {
      "staff_id": "18",
      "display_name": "Karim Hassan",
      "user_name": "karim_h",
      "staff_type": "field",
      "working_hours": 40,
      "staff_status": "active"
    },
    "from": "2026-12-11T00:00:00.000Z",
    "to": "2026-12-12T00:00:00.000Z",
    "slots": [
      {
        "assignment_id": "45",
        "concern_code": "verification",
        "work_status": "assigned",
        "priority": "high",
        "scheduled_start": "2026-12-11T10:00:00.000Z",
        "scheduled_end": "2026-12-11T11:30:00.000Z"
      }
    ]
  }
  ```

---

### 4.4 `POST /api/v1/operations/assignments`
Creates a new assignment and logs the initial `created` event atomically.

- **Allowed roles:** `moderator`
- **Request Body:**
  ```json
  {
    "staff_id": "18",
    "concern_code": "verification",
    "priority": "high",
    "scheduled_start": "2026-12-11T10:00:00.000Z",
    "scheduled_end": "2026-12-11T11:30:00.000Z",
    "due_at": "2026-12-11T14:00:00.000Z",
    "notes": "Verify balcony safety and kitchen appliances."
  }
  ```
- **Response (`201 Created`):** Full `AssignmentItem` with `work_status: "assigned"` and `row_version: 1`.
- **Errors:** `400 VALIDATION_ERROR`, `400 STAFF_INACTIVE`, `400 STAFF_TYPE_MISMATCH`, `404 STAFF_NOT_FOUND`, `409 STAFF_SCHEDULE_CONFLICT`.

---

### 4.5 `GET /api/v1/operations/assignments`
Lists assignments with filters and keyset pagination.

- **Allowed roles:** `moderator`
- **Query Params:**
  - `concern_code`: `ConcernCode`
  - `work_status`: `AssignmentWorkStatus` or comma-separated list (e.g. `declined,no_show`)
  - `priority`: `AssignmentPriority`
  - `staff_id`: `string`
  - `mine`: `boolean` (`true` filters `assigned_by_mod_id = currentUser`)
  - `active`: `boolean` (`true` filters `assigned`, `accepted`, `in_progress`)
  - `needs_reassign`: `boolean` (`true` filters `declined`, `no_show`)
  - `scheduled_from`, `scheduled_to`: ISO UTC datetimes
  - `after_created_at`, `after_assignment_id`, `limit` (`1–100`, default `20`)
- **Response (`200 OK`):** `KeysetPage<AssignmentItem, AssignmentKeysetCursor>`

---

### 4.6 `GET /api/v1/operations/assignments/:assignmentId`
Gets full detail for a single assignment plus its latest lifecycle event.

- **Allowed roles:** `moderator`, `staff` (own assignment only)
- **Response (`200 OK`):** `AssignmentDetailResponse`

---

### 4.7 `PATCH /api/v1/operations/assignments/:assignmentId`
Updates priority, scheduled window, `due_at`, or `notes` on an open assignment (`assigned`, `accepted`, `in_progress`).

- **Allowed roles:** `moderator`
- **Request Body:**
  ```json
  {
    "row_version": 1,
    "priority": "urgent",
    "scheduled_start": "2026-12-11T12:00:00.000Z",
    "scheduled_end": "2026-12-11T13:30:00.000Z",
    "notes": "Rescheduled per landlord request."
  }
  ```
- **Response (`200 OK`):** Updated `AssignmentItem` with `row_version: 2`.
- **Errors:** `404 ASSIGNMENT_NOT_FOUND`, `409 ASSIGNMENT_VERSION_CONFLICT`, `409 INVALID_ASSIGNMENT_TRANSITION`, `409 STAFF_SCHEDULE_CONFLICT`.

---

### 4.8 `POST /api/v1/operations/assignments/:assignmentId/reassign`
Transfers an assignment to a different active, specialization-matching staff member, resets `work_status` to `assigned`, and logs a `reassigned` event.

- **Allowed roles:** `moderator`
- **Request Body:**
  ```json
  {
    "to_staff_id": "22",
    "reason": "Previous assignee reported a schedule conflict.",
    "row_version": 2,
    "scheduled_start": "2026-12-11T15:00:00.000Z",
    "scheduled_end": "2026-12-11T16:30:00.000Z"
  }
  ```
- **Response (`200 OK`):** Updated `AssignmentItem` (`staff_id: "22"`, `work_status: "assigned"`, `row_version: 3`).
- **Errors:** `400 STAFF_TYPE_MISMATCH`, `400 STAFF_INACTIVE`, `409 ASSIGNMENT_VERSION_CONFLICT`, `409 INVALID_ASSIGNMENT_TRANSITION`, `409 SAME_STAFF_REASSIGNMENT`.

---

### 4.9 `POST /api/v1/operations/assignments/:assignmentId/cancel`
Cancels any non-terminal assignment with a mandatory reason.

- **Allowed roles:** `moderator`
- **Request Body:**
  ```json
  {
    "closure_reason": "Landlord withdrew verification request.",
    "row_version": 3
  }
  ```
- **Response (`200 OK`):** Updated `AssignmentItem` (`work_status: "cancelled"`, `closed_at` set, `row_version: 4`).

---

### 4.10 `GET /api/v1/operations/assignments/:assignmentId/events`
Returns the append-only lifecycle audit timeline for an assignment.

- **Allowed roles:** `moderator`, `staff` (own assignment only)
- **Query Params:** `after_occurred_at`, `after_event_id`, `limit` (`1–100`, default `20`)
- **Response (`200 OK`):**
  ```json
  {
    "items": [
      {
        "event_id": "104",
        "assignment_id": "45",
        "event_type": "reassigned",
        "from_status": "declined",
        "to_status": "assigned",
        "from_staff_id": "18",
        "to_staff_id": "22",
        "actor_user_id": "10",
        "actor_name": "Nadia Adel",
        "note": "Previous assignee reported a schedule conflict.",
        "occurred_at": "2026-12-10T19:10:00.000Z"
      }
    ],
    "next_cursor": null,
    "has_more": false
  }
  ```

---

### 4.11 `GET /api/v1/operations/me/assignments`
Lists assignments assigned to the authenticated staff user.

- **Allowed roles:** `staff`
- **Query Params:** `work_status`, `priority`, `concern_code`, `active` (`boolean`), `scheduled_from`, `scheduled_to`, `after_created_at`, `after_assignment_id`, `limit` (`1–100`, default `20`)
- **Response (`200 OK`):** `KeysetPage<AssignmentItem, AssignmentKeysetCursor>`

---

### 4.12 Staff Lifecycle Action Endpoints
All staff transition endpoints require `@Roles('staff')`, verify the caller is the assigned `staff_id`, and enforce optimistic locking via `row_version`:

| Endpoint | Body | Transition |
| :--- | :--- | :--- |
| `POST /operations/assignments/:assignmentId/accept` | `{ "row_version": 1 }` | `assigned` → `accepted` |
| `POST /operations/assignments/:assignmentId/decline` | `{ "row_version": 1, "closure_reason": "..." }` | `assigned` → `declined` |
| `POST /operations/assignments/:assignmentId/start` | `{ "row_version": 2 }` | `accepted` → `in_progress` |
| `POST /operations/assignments/:assignmentId/complete` | `{ "row_version": 3, "outcome_summary": "..." }` | `in_progress` → `completed` |
| `POST /operations/assignments/:assignmentId/no-show` | `{ "row_version": 2, "closure_reason": "...", "outcome_summary": "..." }` | `accepted` \| `in_progress` → `no_show` |

---

### 4.13 `GET /api/v1/operations/staff/:staffId`
Returns a single staff member's operational summary (excluding HR fields) for moderator dispatch.

- **Allowed roles:** `moderator`
- **Query Params (optional paired):** `available_start`, `available_end` (ISO UTC datetimes)
- **Response (`200 OK`):** `StaffDirectoryItem`
- **Errors:** `400 VALIDATION_ERROR`, `404 STAFF_NOT_FOUND`

---

### 4.14 `GET /api/v1/operations/me/dashboard`
Returns the Staff Portal boot overview: staff summary, status counts (`assigned`, `accepted`, `in_progress`, `completed_today`), `pending_acceptance_preview`, and `upcoming_schedule_preview`.

- **Allowed roles:** `staff`
- **Response (`200 OK`):** `StaffDashboardResponse`

---

### 4.15 `GET /api/v1/operations/me/schedule`
Returns the authenticated staff member's own scheduled assignment slots inside a `[from, to]` window.

- **Allowed roles:** `staff`
- **Query Params (required):** `from` (ISO UTC), `to` (ISO UTC, `to > from`)
- **Response (`200 OK`):** `StaffScheduleResponse`

---

## 5. Critical Frontend Integration Rules

1. **Optimistic Locking (`row_version`):**
   - Always read `row_version` from the currently displayed assignment and pass it in `PATCH`, `reassign`, `cancel`, and every staff lifecycle action.
   - If the backend returns `409 ASSIGNMENT_VERSION_CONFLICT`, show a toast (*"This task was updated by someone else. Refreshing latest data..."*) and re-fetch `GET /operations/assignments/:assignmentId`.
2. **Paired Keyset Pagination Cursors:**
   - Send `after_created_at` **and** `after_assignment_id` together (or `after_occurred_at` **and** `after_event_id` for events). Sending only one fails with `400 VALIDATION_ERROR`.
   - Always clear `next_cursor` and reset `items` to `[]` whenever any filter or sort parameter changes.
3. **Smart Staff Picker:**
   - When opening the Assign or Reassign modal for a given `concern_code`, call `GET /operations/staff?concern_code=${concernCode}&status=active` (and pass `available_start` + `available_end` if a schedule slot is entered).
   - Use `CONCERN_TO_STAFF_TYPE[concernCode]` on the client to display clear labels (*"Showing Field Staff"* / *"Showing Office Staff"*), while still handling `400 STAFF_TYPE_MISMATCH`.
4. **Opaque String IDs & UTC Timestamps:**
   - Never coerce `assignment_id`, `staff_id`, or `event_id` to JS `number` (`BigInt` strings can exceed `Number.MAX_SAFE_INTEGER`).
   - Send all dates in UTC ISO 8601 format (`date.toISOString()`) and format to the user's local timezone only in the UI layer.

---

## 6. Error Envelope & Operations Error Code Table

Errors use the global `GlobalExceptionFilter` envelope described in [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md):

```json
{
  "statusCode": 400,
  "errorCode": "STAFF_TYPE_MISMATCH",
  "message": "Verification assignments require field staff.",
  "details": { "concern_code": "verification", "staff_type": "office" },
  "timestamp": "2026-12-10T19:15:00.000Z",
  "path": "/api/v1/operations/assignments",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

| HTTP | `errorCode` | Recommended Frontend Action |
| :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Map `details[].field` + `details[].message` to form inputs |
| `400` | `STAFF_TYPE_MISMATCH` | Show inline error and refresh picker with `concern_code` filter |
| `400` | `STAFF_INACTIVE` | Refresh active staff list (`status=active`) |
| `403` | `INSUFFICIENT_ROLE` | Redirect user to their allowed portal or show 403 page |
| `403` | `ACCOUNT_UNAVAILABLE` | Clear session state and show suspended/inactive account notice |
| `404` | `ASSIGNMENT_NOT_FOUND` | Close detail drawer and remove item from cached list |
| `404` | `STAFF_NOT_FOUND` | Refresh staff directory dropdown |
| `409` | `ASSIGNMENT_VERSION_CONFLICT` | Re-fetch `GET /operations/assignments/:id` and prompt user to retry |
| `409` | `INVALID_ASSIGNMENT_TRANSITION` | Refresh assignment detail so UI buttons sync with latest `work_status` |
| `409` | `STAFF_SCHEDULE_CONFLICT` | Highlight schedule picker and offer **View Schedule** for that staff member |
| `409` | `SAME_STAFF_REASSIGNMENT` | Show inline validation error on `to_staff_id` selector |

---

## 7. Ready-to-Use TypeScript API Client (`operationsApi.ts`)

Built directly on `apiFetch` from [Frontend_Auth_Guide.md](Frontend_Auth_Guide.md):

```ts
import { apiFetch } from './authClient';
import type {
  AssignmentDetailResponse,
  AssignmentEventItem,
  AssignmentItem,
  CancelAssignmentBody,
  ConcernCode,
  CreateAssignmentBody,
  EventKeysetCursor,
  KeysetPage,
  ModeratorDashboardResponse,
  ReassignAssignmentBody,
  StaffCompleteBody,
  StaffDashboardResponse,
  StaffDirectoryItem,
  StaffKeysetCursor,
  StaffNoShowBody,
  StaffReasonBody,
  StaffScheduleResponse,
  StaffVersionOnlyBody,
  UpdateAssignmentBody,
  AssignmentKeysetCursor,
} from './operations.types';

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw err;
  }
  return res.json() as Promise<T>;
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      sp.set(key, String(value));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export const operationsApi = {
  getDashboard: () =>
    apiFetch('/operations/dashboard').then((r) => parseJson<ModeratorDashboardResponse>(r)),

  listStaff: (params: {
    status?: 'active' | 'on_leave' | 'inactive';
    staff_type?: 'field' | 'office';
    concern_code?: ConcernCode;
    search?: string;
    available_start?: string;
    available_end?: string;
    after_created_at?: string;
    after_staff_id?: string;
    limit?: number;
  } = {}) =>
    apiFetch(`/operations/staff${buildQuery(params)}`).then((r) =>
      parseJson<KeysetPage<StaffDirectoryItem, StaffKeysetCursor>>(r),
    ),

  getStaffById: (
    staffId: string,
    params: { available_start?: string; available_end?: string } = {},
  ) =>
    apiFetch(`/operations/staff/${staffId}${buildQuery(params)}`).then((r) =>
      parseJson<StaffDirectoryItem>(r),
    ),

  getStaffSchedule: (staffId: string, from: string, to: string) =>
    apiFetch(`/operations/staff/${staffId}/schedule${buildQuery({ from, to })}`).then((r) =>
      parseJson<StaffScheduleResponse>(r),
    ),

  getMyDashboard: () =>
    apiFetch('/operations/me/dashboard').then((r) =>
      parseJson<StaffDashboardResponse>(r),
    ),

  getMySchedule: (from: string, to: string) =>
    apiFetch(`/operations/me/schedule${buildQuery({ from, to })}`).then((r) =>
      parseJson<StaffScheduleResponse>(r),
    ),

  createAssignment: (body: CreateAssignmentBody) =>
    apiFetch('/operations/assignments', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<AssignmentItem>(r)),

  listAssignments: (params: {
    concern_code?: ConcernCode;
    work_status?: string;
    priority?: string;
    staff_id?: string;
    mine?: boolean;
    active?: boolean;
    needs_reassign?: boolean;
    scheduled_from?: string;
    scheduled_to?: string;
    after_created_at?: string;
    after_assignment_id?: string;
    limit?: number;
  } = {}) =>
    apiFetch(`/operations/assignments${buildQuery(params)}`).then((r) =>
      parseJson<KeysetPage<AssignmentItem, AssignmentKeysetCursor>>(r),
    ),

  getAssignment: (assignmentId: string) =>
    apiFetch(`/operations/assignments/${assignmentId}`).then((r) =>
      parseJson<AssignmentDetailResponse>(r),
    ),

  updateAssignment: (assignmentId: string, body: UpdateAssignmentBody) =>
    apiFetch(`/operations/assignments/${assignmentId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }).then((r) => parseJson<AssignmentItem>(r)),

  reassignAssignment: (assignmentId: string, body: ReassignAssignmentBody) =>
    apiFetch(`/operations/assignments/${assignmentId}/reassign`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<AssignmentItem>(r)),

  cancelAssignment: (assignmentId: string, body: CancelAssignmentBody) =>
    apiFetch(`/operations/assignments/${assignmentId}/cancel`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<AssignmentItem>(r)),

  listAssignmentEvents: (
    assignmentId: string,
    params: { after_occurred_at?: string; after_event_id?: string; limit?: number } = {},
  ) =>
    apiFetch(`/operations/assignments/${assignmentId}/events${buildQuery(params)}`).then((r) =>
      parseJson<KeysetPage<AssignmentEventItem, EventKeysetCursor>>(r),
    ),

  listMyAssignments: (params: {
    work_status?: string;
    priority?: string;
    concern_code?: ConcernCode;
    active?: boolean;
    scheduled_from?: string;
    scheduled_to?: string;
    after_created_at?: string;
    after_assignment_id?: string;
    limit?: number;
  } = {}) =>
    apiFetch(`/operations/me/assignments${buildQuery(params)}`).then((r) =>
      parseJson<KeysetPage<AssignmentItem, AssignmentKeysetCursor>>(r),
    ),

  acceptAssignment: (assignmentId: string, body: StaffVersionOnlyBody) =>
    apiFetch(`/operations/assignments/${assignmentId}/accept`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<AssignmentItem>(r)),

  declineAssignment: (assignmentId: string, body: StaffReasonBody) =>
    apiFetch(`/operations/assignments/${assignmentId}/decline`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<AssignmentItem>(r)),

  startAssignment: (assignmentId: string, body: StaffVersionOnlyBody) =>
    apiFetch(`/operations/assignments/${assignmentId}/start`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<AssignmentItem>(r)),

  completeAssignment: (assignmentId: string, body: StaffCompleteBody) =>
    apiFetch(`/operations/assignments/${assignmentId}/complete`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<AssignmentItem>(r)),

  noShowAssignment: (assignmentId: string, body: StaffNoShowBody) =>
    apiFetch(`/operations/assignments/${assignmentId}/no-show`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => parseJson<AssignmentItem>(r)),
};
```

---

## 8. Development & Mocking Notes

> [!NOTE]
> **Backend Live on `trunk`:** All `/api/v1/operations/*` endpoints in this guide are implemented and live on `trunk`. No mocks are needed for Operations routes.

- **Pending Requests Dashboard Card:** **F5 (`Properties` verification & listings) is now live on `trunk`** — connect verification pending requests to `GET /moderation/verification-requests?status=pending` and dispatch via `POST /moderation/verification-requests/:requestId/assign`. Viewing and rental application queues will connect once **F7 (`Viewings` & `Rentals`)** and **F9 (`Rentals` extensions)** ship; until then, keep those non-verification pending request categories mocked.
- **No Notes Endpoint:** `assignment_events` tracks lifecycle transitions only (`created`, `reassigned`, `accepted`, `started`, `completed`, `cancelled`, `declined`, `no_show`). Use the `notes` field on `POST` / `PATCH /operations/assignments` for operational instructions.
