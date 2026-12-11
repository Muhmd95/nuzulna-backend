# Nuzulna — Operations Module & Moderator Portal Design

## 1. Overview & Architectural Boundaries

### Base URL

```text
/api/v1
```

### Auth Header

All endpoints in the **Operations** module require a Bearer JWT access token:

```text
Authorization: Bearer <access_token>
```

### Standard Status Codes

| Code | Meaning |
| --- | --- |
| `200` | OK |
| `201` | Created |
| `204` | No Content |
| `400` | Bad Request (Zod validation failure, staff specialization mismatch, or inactive assignee) |
| `401` | Unauthorized (missing, invalid, or expired token) |
| `403` | Forbidden (insufficient role or inactive account/staff) |
| `404` | Not Found (assignment or staff member does not exist) |
| `409` | Conflict (stale `row_version` optimistic lock failure, invalid `work_status` transition, or scheduling overlap) |

### Module Dependency Rules

Per `test/support/module-boundaries.ts` and `docs/architecture/module-boundaries.md`:

- `operations` depends **only** on `identity` (to verify moderators and active staff).
- Domain request modules (`properties`, `rentals`, `viewings`) depend on `operations` through `OperationsFacade` — **never the reverse**.
- `admin` manages user/staff/moderator provisioning (`/api/v1/admin/*`) and reads `v_admin_staff_overview`, while **only `moderator` users** create and manage staff assignments in `operations`.
- This guarantees a strictly acyclic dependency graph (DAG) passing `npm run test:architecture`.

```mermaid
flowchart LR
    Identity["Identity"]
    Operations["Operations<br/>(Assignments, Events, Dispatch Views, Schedules)"]
    Properties["Properties (F5)<br/>verification_requests"]
    Rentals["Rentals (F7/F9)<br/>rental_applications, extension_requests"]
    Viewings["Viewings (F7)<br/>viewing_requests"]
    Admin["Admin<br/>(Management & Dashboards)"]

    Operations --> Identity
    Properties --> Operations
    Rentals --> Operations
    Viewings --> Operations
    Admin --> Operations
    Admin --> Identity
```

### Delivery Scope

- **Current Scope (F4 — Operations Module):** Delivers the complete Operations vertical slice: Moderator Portal context & dashboard, Staff Dispatch Directory & Schedules, Assignments Dispatch & Audit Timeline, Staff Work Queue, and `OperationsFacade`.
- **Future Slices (F5–F9):** Domain request tables (`verification_requests`, `viewing_requests`, `rental_applications`, `extension_requests`) live in their owning modules (`properties`, `viewings`, `rentals`). Each owning module will expose its pending request queue and an `assign` endpoint that calls `OperationsFacade.createAssignment(...)` inside a transaction to attach `assignment_id`.

---

## 2. Roles, Staff Specialization & Authorization

### Moderator Role & Guards

- **Provisioning:** Admins provision active moderators via `POST /api/v1/admin/moderators` (`account_status = 'active'`, `role_type = 'moderator'`, `moderators` row created).
- **Guard Pipeline:**
  1. `JwtAuthGuard` validates the Bearer JWT and populates `@CurrentUser()`.
  2. `RolesGuard` verifies **live against PostgreSQL** that `users.account_status = 'active'`, `users.role_type = 'moderator'` (or `'staff'` on staff routes), and the matching subtype row exists.
- **Full Moderator Access (No Scope Restrictions):** Every active `moderator` has full operational access across all `concern_code` values by role (`moderators.scope` and `moderation_scope_type` are removed). **Admins do not create or mutate assignments** — assignment dispatch and lifecycle management belong exclusively to `moderator` (and execution transitions to the assigned `staff`).

### Data Isolation (No HR Leakage)

- Moderators read staff information exclusively from the PostgreSQL view `v_moderator_staff_directory`, which omits sensitive HR/PII columns (`salary`, `hire_date`, `national_id`).
- Once `GET /api/v1/operations/staff` is active, moderator access to `GET /api/v1/admin/staff` (which exposes `salary` and `hire_date`) will be restricted to `admin` only.

### Staff Specialization (2 Types — `staff_type`)

Staff are divided into two operational specializations via a `staff_type` enum (`field` | `office`):

| `staff_type` | Description | Allowed `concern_code` Values |
| --- | --- | --- |
| `field` | On-site field staff (inspections, property tours, site visits) | `verification`, `viewing` *(future: `maintenance`)* |
| `office` | Back-office staff (application review, lease extensions, support) | `application`, `extension` *(future: `conversation`)* |

### Dual Enforcement (UX Filter + Backend Validation)

- **Frontend UX Filtering:** When assigning a request of a known `concern_code` (e.g., `verification`), the portal calls `GET /api/v1/operations/staff?concern_code=verification`, automatically displaying only `active` `field` staff sorted by lowest active workload. In the full Staff Directory tab, moderators can browse both `field` and `office` staff.
- **Backend Strict Validation:** On both `POST /operations/assignments` and `POST /operations/assignments/:assignmentId/reassign`, the service validates:
  1. Target `users.account_status = 'active'` and `staff.status = 'active'` (`400 STAFF_INACTIVE` otherwise).
  2. Target `staff.staff_type` matches the required type for `concern_code` (`400 STAFF_TYPE_MISMATCH` if mismatched).
  3. On `reassign`, `to_staff_id` differs from the current `staff_id` (`409 SAME_STAFF_REASSIGNMENT`).

---

## 3. Moderator Portal Layout & Dashboard Design

### Portal Navigation

```text
Moderator Portal Sidebar
├── 1. Dashboard            (3 simple overview sections: Pending Requests, Active Tasks, Active Staff)
├── 2. Assignments          (Full searchable/filterable assignment queue + reassign/cancel/audit timeline)
├── 3. Staff Directory      (Field & Office staff list, live workload, availability check & calendar)
└── [Future F5–F10 Tabs]
    ├── 4. Requests Inbox   (Unassigned verification, viewing, application, and extension requests)
    └── 5. Moderation       (Listing moderation, review moderation, user moderation)
```

### Simple 3-Section Dashboard

The dashboard opens to a clean, single-screen overview containing **3 sections**. Each section shows:
- A **summary count** badge.
- At most **3 preview items** (`max 3`).
- A **"View All"** button that navigates to the full paginated list endpoint.

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  NUZULNA MODERATOR PORTAL                               [Profile / Logout]  │
├────────────────────────────────────────────────────────────────────────────┤
│  1. Pending Requests (12)                                   [ View All → ] │
│   • Verification — Apartment #104 (Nasr City)   · 10m ago     [ Assign ]   │
│   • Viewing      — Apartment #218 (Maadi)       · 25m ago     [ Assign ]   │
│   • Application  — Listing #87 (Dokki)          · 1h ago      [ Assign ]   │
├────────────────────────────────────────────────────────────────────────────┤
│  2. Active Tasks — My Open Assignments (9)                  [ View All → ] │
│   • #45 Verification · Karim Hassan  [assigned]   · High      [ Details ]  │
│   • #42 Viewing      · Ahmed Ali     [in_progress]· Urgent    [ Details ]  │
│   • #39 Application  · Sara Nabil    [accepted]   · Normal    [ Details ]  │
├────────────────────────────────────────────────────────────────────────────┤
│  3. Active Staff (6 total · 4 Field · 2 Office)             [ View All → ] │
│   • Karim Hassan   [Field]  · 1 active task                   [ Schedule ] │
│   • Omar Tarek     [Field]  · 2 active tasks                  [ Schedule ] │
│   • Sara Nabil     [Office] · 1 active task                   [ Schedule ] │
└────────────────────────────────────────────────────────────────────────────┘
```

#### Section Definitions

1. **Pending Requests** *(populated by F5/F7 domain modules)*:
   - Shows total count of unassigned requests + up to **3** newest pending requests, each with a quick **Assign** action.
   - **View All** opens the full paginated pending requests list in the domain modules.
2. **Active Tasks** *(owned by Operations)*:
   - Shows total count of open assignments **created by the logged-in moderator (`assigned_by_mod_id = currentModerator`) that staff have not completed yet** (`work_status IN ('assigned', 'accepted', 'in_progress')`).
   - Shows up to **3** newest active assignments (`created_at DESC, assignment_id DESC`).
   - **View All** calls `GET /api/v1/operations/assignments?mine=true&active=true`.
3. **Active Staff** *(owned by Operations)*:
   - Shows total count of active staff (`total`, `field`, `office`) from `v_moderator_staff_directory` (`staff_status = 'active'`, `account_status = 'active'`).
   - Shows up to **3** active staff ordered by lowest active workload (`active_assignments_count ASC`).
   - **View All** calls `GET /api/v1/operations/staff?status=active`.

#### Sample Response (`GET /api/v1/operations/dashboard`)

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

> **Note on Pending Requests:** Because `operations` cannot depend on `properties`, `rentals`, or `viewings`, `GET /api/v1/operations/dashboard` returns `active_tasks_*` and `active_staff_*` cleanly within module boundaries. Pending requests counts and max-3 previews are served by the owning modules (or aggregated at the frontend / top-level dashboard layer) when F5–F7 are implemented.

---

## 4. Database Schema Changes & Views (Planned Migration `0018_operations_foundation`)

Current tables in PostgreSQL (`0003`, `0010`): `staff_assignments` and `assignment_events`. Before implementing the Operations slice, one focused migration (`20261210000018_operations_foundation/migration.sql`) aligns the schema with the design above.

### 4.1 Schema Alterations

1. **Staff Specialization (`staff.staff_type`):**
   ```sql
   CREATE TYPE staff_type AS ENUM ('field', 'office');

   ALTER TABLE staff
     ADD COLUMN staff_type staff_type NOT NULL DEFAULT 'field';

   CREATE INDEX idx_staff_status_type
     ON staff (status, staff_type);
   ```
   *(Requires updating `admin/management` staff provisioning/update/list DTOs and views to support `staff_type`.)*

2. **Remove Moderator Scope (`moderators.scope` & `moderation_scope_type`):**
   Moderators have full operational access across all `concern_code` values by role, so `moderators.scope` and `moderation_scope_type` are dropped *(along with updating `admin/management` DTOs/service/repo and `identity.enums.ts`)*:
   ```sql
   ALTER TABLE moderators
     DROP COLUMN scope;

   DROP TYPE moderation_scope_type;
   ```

3. **Unified Event Actor (`assignment_events.actor_user_id`):**
   Currently `assignment_events.actor_mod_id` references `moderators(moderator_id)`, which prevents recording Staff transitions (`accept`, `decline`, `start`, `complete`, `no_show`). Replacing it with `actor_user_id` referencing `users(user_id)` covers Moderators, Staff, and System (`NULL`) uniformly:
   ```sql
   ALTER TABLE assignment_events
     DROP CONSTRAINT fk_assignment_events_actor,
     DROP COLUMN actor_mod_id,
     ADD COLUMN actor_user_id BIGINT,
     ADD CONSTRAINT fk_assignment_events_actor
       FOREIGN KEY (actor_user_id) REFERENCES users (user_id) ON DELETE SET NULL;
   ```

4. **Remove `note_added` and `handed_over` from assignment enums:**
   Drop `chk_assignment_events_note_added`, `chk_assignment_events_reassigned`, and `chk_staff_assignments_closed_at`, then recreate `assignment_event_type` (without `note_added` and `handed_over`) and `assignment_work_status` (without `handed_over`), and restore the check constraints and column default:
   ```sql
   ALTER TABLE assignment_events
     DROP CONSTRAINT chk_assignment_events_note_added,
     DROP CONSTRAINT chk_assignment_events_reassigned;

   ALTER TYPE assignment_event_type RENAME TO assignment_event_type_old;

   CREATE TYPE assignment_event_type AS ENUM (
     'created',
     'reassigned',
     'accepted',
     'started',
     'completed',
     'cancelled',
     'declined',
     'no_show'
   );

   ALTER TABLE assignment_events
     ALTER COLUMN event_type TYPE assignment_event_type
     USING event_type::text::assignment_event_type;

   DROP TYPE assignment_event_type_old;

   ALTER TABLE assignment_events
     ADD CONSTRAINT chk_assignment_events_reassigned
       CHECK (event_type <> 'reassigned' OR (from_staff_id IS NOT NULL AND to_staff_id IS NOT NULL));

   ALTER TABLE staff_assignments
     DROP CONSTRAINT chk_staff_assignments_closed_at,
     ALTER COLUMN work_status DROP DEFAULT;

   ALTER TYPE assignment_work_status RENAME TO assignment_work_status_old;

   CREATE TYPE assignment_work_status AS ENUM (
     'assigned',
     'accepted',
     'in_progress',
     'completed',
     'cancelled',
     'declined',
     'no_show'
   );

   ALTER TABLE staff_assignments
     ALTER COLUMN work_status TYPE assignment_work_status
     USING work_status::text::assignment_work_status,
     ALTER COLUMN work_status SET DEFAULT 'assigned';

   ALTER TABLE assignment_events
     ALTER COLUMN from_status TYPE assignment_work_status
     USING from_status::text::assignment_work_status,
     ALTER COLUMN to_status TYPE assignment_work_status
     USING to_status::text::assignment_work_status;

   DROP TYPE assignment_work_status_old;

   ALTER TABLE staff_assignments
     ADD CONSTRAINT chk_staff_assignments_closed_at
       CHECK (closed_at IS NULL OR work_status NOT IN ('assigned', 'accepted', 'in_progress'));
   ```

5. **Operational & Keyset Indexes:**
   ```sql
   CREATE INDEX idx_staff_assignments_created_keyset
     ON staff_assignments (created_at DESC, assignment_id DESC);

   CREATE INDEX idx_staff_assignments_staff_status
     ON staff_assignments (staff_id, work_status);

   CREATE INDEX idx_staff_assignments_mod_status
     ON staff_assignments (assigned_by_mod_id, work_status, created_at DESC, assignment_id DESC);

   CREATE INDEX idx_staff_assignments_concern_status
     ON staff_assignments (concern_code, work_status);

   CREATE INDEX idx_staff_assignments_staff_schedule
     ON staff_assignments (staff_id, scheduled_start, scheduled_end)
     WHERE scheduled_start IS NOT NULL;

   CREATE INDEX idx_assignment_events_assignment_time
     ON assignment_events (assignment_id, occurred_at DESC, event_id DESC);
   ```

### 4.2 Real-Time PostgreSQL Views (Moderator vs. Admin)

Both are regular PostgreSQL `VIEW`s so workload counts (`active_assignments_count`, `in_progress_count`) reflect assignments immediately in real time without materialized view staleness. `LEFT JOIN` ensures newly provisioned staff with no profile or zero assignments still appear with `0` counts.

```sql
-- 1. Moderator Operational View (NO salary, hire_date, or national_id)
CREATE OR REPLACE VIEW v_moderator_staff_directory AS
SELECT
  s.staff_id,
  u.user_name,
  u.email,
  u.phone_number,
  p.display_name,
  p.profile_picture_url,
  s.job_title,
  s.staff_type,
  s.working_hours,
  s.status AS staff_status,
  u.account_status,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status IN ('assigned', 'accepted', 'in_progress')
  )::int AS active_assignments_count,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status = 'in_progress'
  )::int AS in_progress_count,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status = 'completed'
      AND sa.completed_at >= date_trunc('day', now())
  )::int AS completed_today_count,
  u.created_at,
  s.updated_at
FROM staff s
INNER JOIN users u ON u.user_id = s.staff_id
LEFT JOIN profiles p ON p.user_id = s.staff_id
LEFT JOIN staff_assignments sa ON sa.staff_id = s.staff_id
GROUP BY
  s.staff_id,
  u.user_name,
  u.email,
  u.phone_number,
  p.display_name,
  p.profile_picture_url,
  s.job_title,
  s.staff_type,
  s.working_hours,
  s.status,
  u.account_status,
  u.created_at,
  s.updated_at;

-- 2. Admin HR & Performance Overview View (Includes salary, hire_date, national_id)
CREATE OR REPLACE VIEW v_admin_staff_overview AS
SELECT
  s.staff_id,
  u.user_name,
  u.email,
  u.phone_number,
  u.national_id,
  p.display_name,
  s.job_title,
  s.staff_type,
  s.salary,
  s.hire_date,
  s.working_hours,
  s.status AS staff_status,
  u.account_status,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status IN ('assigned', 'accepted', 'in_progress')
  )::int AS active_assignments_count,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status = 'completed'
  )::int AS total_completed_count,
  COUNT(sa.assignment_id) FILTER (
    WHERE sa.work_status = 'declined'
  )::int AS total_declined_count,
  u.created_at,
  s.updated_at
FROM staff s
INNER JOIN users u ON u.user_id = s.staff_id
LEFT JOIN profiles p ON p.user_id = s.staff_id
LEFT JOIN staff_assignments sa ON sa.staff_id = s.staff_id
GROUP BY
  s.staff_id,
  u.user_name,
  u.email,
  u.phone_number,
  u.national_id,
  p.display_name,
  s.job_title,
  s.staff_type,
  s.salary,
  s.hire_date,
  s.working_hours,
  s.status,
  u.account_status,
  u.created_at,
  s.updated_at;
```

> **Prisma 7 Integration Note:** Add `"views"` to `previewFeatures` in `prisma/schema.prisma` and declare `view v_moderator_staff_directory` and `view v_admin_staff_overview` (with `staff_id BigInt @unique`) for typed read queries. If `prisma-dbml-generator` does not support `view` blocks during `npm run db:generate`, repositories query the PostgreSQL views via `prisma.$queryRaw` with explicit typed row interfaces in `*.types.ts`.

---

## 5. Assignment Lifecycle State Machine

### State Diagram

```mermaid
stateDiagram-v2
    [*] --> assigned : POST /operations/assignments<br/>(Moderator / Facade)

    assigned --> accepted : Staff accept
    assigned --> declined : Staff decline (reason required)
    assigned --> cancelled : Moderator cancel
    assigned --> assigned : Moderator reassign

    accepted --> in_progress : Staff start
    accepted --> no_show : Staff no-show
    accepted --> cancelled : Moderator cancel
    accepted --> assigned : Moderator reassign

    in_progress --> completed : Staff complete (outcome_summary)
    in_progress --> no_show : Staff no-show
    in_progress --> cancelled : Moderator cancel
    in_progress --> assigned : Moderator reassign

    declined --> assigned : Moderator reassign
    declined --> cancelled : Moderator cancel
    no_show --> assigned : Moderator reassign
    no_show --> cancelled : Moderator cancel

    completed --> [*]
    cancelled --> [*]
```

### Transition Matrix

| From Status | Action | Allowed Actor | To Status | Field & Timestamp Side Effects | Event Logged (`assignment_events`) |
| --- | --- | --- | --- | --- | --- |
| *(new)* | Create assignment | Moderator, Facade | `assigned` | `assigned_at = now()`, `row_version = 1` | `created` (`to_status = 'assigned'`, `to_staff_id`) |
| `assigned` | `accept` | Assigned `staff` | `accepted` | `accepted_at = now()`, `row_version + 1` | `accepted` (`assigned` → `accepted`) |
| `assigned` | `decline` | Assigned `staff` | `declined` | `closed_at = now()`, `closure_reason`, `row_version + 1` | `declined` (`assigned` → `declined`, `note = closure_reason`) |
| `accepted` | `start` | Assigned `staff` | `in_progress` | `started_at = now()`, `row_version + 1` | `started` (`accepted` → `in_progress`) |
| `in_progress` | `complete` | Assigned `staff` | `completed` | `completed_at = now()`, `closed_at = now()`, `outcome_summary`, `row_version + 1` | `completed` (`in_progress` → `completed`, `note = outcome_summary`) |
| `accepted`, `in_progress` | `no-show` | Assigned `staff` | `no_show` | `closed_at = now()`, `closure_reason`, `outcome_summary`, `row_version + 1` | `no_show` (`from_status` → `no_show`, `note`) |
| `assigned`, `accepted`, `in_progress`, `declined`, `no_show` | `reassign` | Moderator | `assigned` | `staff_id = to_staff_id`, `assigned_at = now()`, clears `accepted_at`/`started_at`/`closed_at`/`closure_reason`, `row_version + 1` | `reassigned` (`from_staff_id`, `to_staff_id`, `from_status` → `assigned`, `note = reason`) |
| `assigned`, `accepted`, `in_progress`, `declined`, `no_show` | `cancel` | Moderator | `cancelled` | `closed_at = now()`, `closure_reason`, `row_version + 1` | `cancelled` (`from_status` → `cancelled`, `note = closure_reason`) |

### Database Check Constraints Enforced

- `chk_staff_assignments_window`: `scheduled_start IS NULL OR scheduled_end IS NULL OR scheduled_end > scheduled_start`
- `chk_staff_assignments_closed_at`: `closed_at IS NULL OR work_status NOT IN ('assigned', 'accepted', 'in_progress')`
- `chk_staff_assignments_row_version`: `row_version > 0`
- `chk_assignment_events_reassigned`: `event_type <> 'reassigned' OR (from_staff_id IS NOT NULL AND to_staff_id IS NOT NULL)`

---

## 6. Complete API Reference (`/api/v1/operations/*`)

### Wire Conventions

- All JSON bodies, responses, and query parameters use **`snake_case`**; route path params use **`camelCase`** (`:assignmentId`, `:staffId`).
- All `BigInt` IDs are serialized as numeric strings (`^[1-9]\d*$`).
- All timestamps use ISO 8601 UTC strings (`.toISOString()`).
- List endpoints use **keyset pagination** (`after_created_at` + `after_assignment_id`, or `after_occurred_at` + `after_event_id`, plus `limit` defaulted to `20`, max `100`) — never `LIMIT/OFFSET`.
- Mutations on existing assignments require `row_version` for optimistic concurrency control (`409 Conflict` if stale).

---

### Group A — Moderator Portal & Dashboard

| Method | Path | Roles / Guard | Description |
| --- | --- | --- | --- |
| `GET` | `/operations/dashboard` | `moderator` | Returns `active_tasks_count` + max 3 `active_tasks_preview` (assignments created by `currentModerator` where `work_status IN ('assigned', 'accepted', 'in_progress')`) and `active_staff_counts` (`total`, `field`, `office`) + max 3 `active_staff_preview` ordered by lowest active workload. |

---

### Group B — Staff Dispatch Directory & Schedules

| Method | Path | Roles / Guard | Query / Params | Response / Behavior |
| --- | --- | --- | --- | --- |
| `GET` | `/operations/staff` | `moderator` | Query: `status` (`active` \| `on_leave` \| `inactive`, default `active`), `staff_type` (`field` \| `office`), `concern_code` (maps automatically to `field` or `office`), `search` (matches `user_name`, `display_name`, `job_title`), `available_start`, `available_end` (paired ISO datetimes), keyset cursor (`after_created_at`, `after_staff_id`, `limit`). | Reads from `v_moderator_staff_directory` (no `salary`, `hire_date`, `national_id`), ordered by `(created_at DESC, staff_id DESC)`. When `available_start`/`available_end` are supplied, computes `is_available_in_window` and `conflicting_slots_count` against scheduled active assignments. |
| `GET` | `/operations/staff/:staffId/schedule` | `moderator`, `staff` (own `:staffId` only) | Param: `staffId`<br>Query: `from` (ISO datetime), `to` (ISO datetime, `to > from`). | Returns staff summary (`staff_id`, `display_name`, `staff_type`, `working_hours`, `staff_status`) and overlapping scheduled assignments (`assignment_id`, `concern_code`, `work_status`, `priority`, `scheduled_start`, `scheduled_end`). |

---

### Group C — Assignments Management (Moderator Only)

| Method | Path | Roles / Guard | Request Body / Query | Behavior & Response |
| --- | --- | --- | --- | --- |
| `POST` | `/operations/assignments` | `moderator` | Body: `staff_id`, `concern_code`, `priority` (`normal` default), `scheduled_start?`, `scheduled_end?`, `due_at?`, `notes?` | Validates active staff (`400 STAFF_INACTIVE`), `staff_type` compatibility (`400 STAFF_TYPE_MISMATCH`), schedule window (`scheduled_end > scheduled_start`), and optional slot conflict check (`409` if overlapping active scheduled assignment). Inserts `staff_assignments` + `assignment_events` (`created`, `actor_user_id`) atomically. Returns `201`. |
| `GET` | `/operations/assignments` | `moderator` | Query: `concern_code`, `work_status` (single or comma-separated, e.g. `declined,no_show`), `priority`, `staff_id`, `mine` (`boolean`: filters `assigned_by_mod_id = currentUser`), `active` (`boolean`: filters `assigned`, `accepted`, `in_progress`), `needs_reassign` (`boolean`: filters `declined`, `no_show`), `scheduled_from`, `scheduled_to`, `after_created_at`, `after_assignment_id`, `limit`. | Keyset-paginated list of assignments (`items`, `next_cursor`, `has_more`) ordered by `(created_at DESC, assignment_id DESC)`. |
| `GET` | `/operations/assignments/:assignmentId` | `moderator`, `staff` (own assignment only) | Param: `assignmentId` | Full assignment details including assignee summary, assigning moderator ID, timestamps, `row_version`, and latest event summary. |
| `PATCH` | `/operations/assignments/:assignmentId` | `moderator` | Body: `row_version` (required), plus at least one of `priority`, `scheduled_start`, `scheduled_end`, `due_at`, `notes`. | Updates open assignment (`assigned`, `accepted`, `in_progress`). Increments `row_version` (`409` on mismatch). |
| `POST` | `/operations/assignments/:assignmentId/reassign` | `moderator` | Body: `to_staff_id`, `reason` (required), `row_version` (required), `scheduled_start?`, `scheduled_end?`, `due_at?` | Validates new staff is active (`400 STAFF_INACTIVE`) and matches `concern_code` specialization (`400 STAFF_TYPE_MISMATCH`), resets `work_status` to `assigned`, updates `assigned_at = now()`, clears prior execution timestamps, increments `row_version`, and appends `reassigned` event (`from_staff_id`, `to_staff_id`, `actor_user_id`, `note = reason`). |
| `POST` | `/operations/assignments/:assignmentId/cancel` | `moderator` | Body: `closure_reason` (required), `row_version` (required) | Transitions non-terminal assignment to `cancelled`, sets `closed_at = now()`, increments `row_version`, and logs `cancelled` event. |
| `GET` | `/operations/assignments/:assignmentId/events` | `moderator`, `staff` (own assignment only) | Param: `assignmentId`<br>Query: `after_occurred_at`, `after_event_id`, `limit` | Returns keyset-paginated audit timeline ordered chronologically (`occurred_at DESC, event_id DESC` or ascending timeline) with `actor_user_id` and actor display name. |

---

### Group D — Staff Work Queue (Staff Role)

| Method | Path | Roles / Guard | Request Body / Query | Transition & Behavior |
| --- | --- | --- | --- | --- |
| `GET` | `/operations/me/assignments` | `staff` | Query: `work_status`, `priority`, `concern_code`, `active` (`boolean`), `after_created_at`, `after_assignment_id`, `limit` | Keyset-paginated work queue scoped strictly to `staff_id = currentUser.userId`. |
| `POST` | `/operations/assignments/:assignmentId/accept` | `staff` (assignee only) | Body: `row_version` | `assigned` → `accepted` (`accepted_at = now()`). |
| `POST` | `/operations/assignments/:assignmentId/decline` | `staff` (assignee only) | Body: `row_version`, `closure_reason` (required) | `assigned` → `declined` (`closed_at = now()`). Surfaces task for moderator reassignment. |
| `POST` | `/operations/assignments/:assignmentId/start` | `staff` (assignee only) | Body: `row_version` | `accepted` → `in_progress` (`started_at = now()`). |
| `POST` | `/operations/assignments/:assignmentId/complete` | `staff` (assignee only) | Body: `row_version`, `outcome_summary` (required) | `in_progress` → `completed` (`completed_at = now()`, `closed_at = now()`). |
| `POST` | `/operations/assignments/:assignmentId/no-show` | `staff` (assignee only) | Body: `row_version`, `closure_reason` (required), `outcome_summary?` | `accepted` \| `in_progress` → `no_show` (`closed_at = now()`). |

---

### Group E — Existing Identity Endpoints Used by Moderators

| Method | Path | Auth | Purpose in Portal |
| --- | --- | --- | --- |
| `POST` | `/auth/login` | Public | Moderator sign-in (returns access token + session cookies/credentials) |
| `POST` | `/auth/refresh` | Session/Cookie | Rotate refresh token and renew JWT access token |
| `POST` | `/auth/logout` | Session/Cookie | Revoke current session and clear cookies |
| `GET` | `/me/sessions` | Bearer | List active moderator sessions |
| `DELETE` | `/me/sessions/:sessionId` | Bearer | Revoke a specific session |
| `GET` | `/me/profile` | Bearer | Load moderator's own profile header |
| `PUT` / `PATCH` | `/me/profile` | Bearer | Update moderator's own profile details |
| `PATCH` / `DELETE` | `/me/profile/picture` | Bearer | Manage moderator's own avatar |

---

## 7. Cross-Module Integration (`OperationsFacade` & Future F5–F10)

### 7.1 `OperationsFacade` & `public/operations.types.ts`

Update `src/modules/operations/public/operations.types.ts` so its types match Prisma enums (`concern_type`, `assignment_work_status`, `assignment_priority`, `staff_type`) rather than placeholder strings:

- `ConcernCode`: `'verification' | 'viewing' | 'application' | 'extension' | 'maintenance' | 'conversation'`
- `AssignmentWorkStatus`: `'assigned' | 'accepted' | 'in_progress' | 'completed' | 'cancelled' | 'declined' | 'no_show'`
- `AssignmentPriority`: `'low' | 'normal' | 'high' | 'urgent'`
- `StaffSpecialization`: `'field' | 'office'`

Methods exposed on `OperationsFacade`:

```ts
export interface OperationsFacade {
  createAssignment(
    input: CreateStaffAssignmentInput,
    tx?: PrismaTransactionClient,
  ): Promise<StaffAssignmentSummary>;

  getAssignmentSummary(
    assignmentId: bigint,
  ): Promise<StaffAssignmentSummary | null>;

  getStaffAvailability(
    query: StaffAvailabilityQuery,
  ): Promise<readonly AvailableStaffSummary[]>;
}
```

### 7.2 How Future Modules Plug Into the Portal (F5–F9)

| Module | Request Table | `concern_code` | Required `staff_type` | Planned Integration Pattern |
| --- | --- | --- | --- | --- |
| `Properties` (F5) | `verification_requests` | `verification` | `field` | `GET /properties/verification-requests?status=pending` + `POST /properties/verification-requests/:requestId/assign` calls `OperationsFacade.createAssignment(...)` in a transaction and sets `verification_requests.assignment_id`. |
| `Viewings` (F7) | `viewing_requests` | `viewing` | `field` | `GET /viewings/requests?status=pending` + `POST /viewings/requests/:requestId/assign` checks `OperationsFacade.getStaffAvailability(...)`, calls `createAssignment(...)`, and links `viewing_requests.assignment_id`. |
| `Rentals` (F7) | `rental_applications` | `application` | `office` | `GET /rentals/applications?status=pending` + `POST /rentals/applications/:applicationId/assign` calls `createAssignment(...)` and links `rental_applications.assignment_id`. |
| `Rentals` (F9) | `extension_requests` | `extension` | `office` | Future migration adds `assignment_id` FK; follows the same facade pattern. |

---

## 8. Planned NestJS Vertical-Slice Structure (`src/modules/operations/`)

Following `AGENTS.md` and `.agents/skills/nuzulna-feature-slice/SKILL.md` with no extra layers:

```text
src/modules/operations/
├── operations.module.ts
├── operations.facade.ts
├── public/
│   └── operations.types.ts
└── internal/
    ├── assignments/
    │   ├── dto/
    │   │   └── assignments.dto.ts          # Zod schemas + createZodDto() for dashboard, assignments, events, staff queue
    │   ├── domain/
    │   │   └── assignment-rules.ts         # Pure TS: concern_code <-> staff_type mapping, state transition matrix
    │   ├── assignments.controller.ts       # Moderator dispatch + Dashboard + Staff work queue routes
    │   ├── assignments.service.ts          # Role/ownership checks, state transitions, DTO mapping
    │   ├── assignments.repository.ts       # Prisma transactions (assignment + event) + keyset queries
    │   ├── assignments.types.ts            # CamelCase Input & snake_case Record interfaces
    │   ├── assignments.module.ts
    │   └── specs/
    │       ├── assignments.controller.spec.ts
    │       ├── assignments.service.spec.ts
    │       └── assignments.repository.spec.ts
    └── schedules/
        ├── dto/
        │   └── schedules.dto.ts            # Staff directory query/response + staff schedule window DTOs
        ├── schedules.controller.ts         # GET /operations/staff & GET /operations/staff/:staffId/schedule
        ├── schedules.service.ts            # Window availability calculation + DTO mapping
        ├── schedules.repository.ts         # Reads v_moderator_staff_directory + scheduled assignment slots
        ├── schedules.types.ts
        ├── schedules.module.ts
        └── specs/
            ├── schedules.controller.spec.ts
            ├── schedules.service.spec.ts
            └── schedules.repository.spec.ts
```
