# Nuzulna — Operations API Reference

> **Status:** Live — matches `src/modules/operations/internal/assignments/assignments.controller.ts` (13 routes) and `src/modules/operations/internal/schedules/schedules.controller.ts` (4 routes).  
> Staff assignments are created atomically inside PostgreSQL lifecycle functions when moderators assign domain requests in `Properties` (`verification_requests`) or `Rentals` (`applications`, `viewings`, `extensions`) — there is **no** `POST /operations/assignments` or `POST /operations/assignments/:assignmentId/reassign` HTTP endpoint.

## Base URL & Ownership

- Base prefix: `/api/v1/operations`
- **Owned tables:** `staff_assignments`, `assignment_events`
- **Owned view:** `v_moderator_staff_directory` (joins `profiles.phone_number` after migration `0019`)
- **Cross-module dependency:** `Identity` only (`Viewings` was merged into `Rentals` in `20261216225500_viewings_in_rentals`).

---

## 1. Assignments & Dashboards (`internal/assignments`)

| Method | Path | Roles | Status | Description |
| --- | --- | --- | :---: | --- |
| `GET` | `/operations/dashboard` | `moderator` | 200 | Aggregated moderator dispatch KPIs and assignment counts |
| `GET` | `/operations/me/dashboard` | `staff` | 200 | Authenticated staff member's personal workload KPIs |
| `GET` | `/operations/me/assignments` | `staff` | 200 | Keyset-paginated assignments belonging to the authenticated staff member |
| `GET` | `/operations/assignments` | `moderator` | 200 | Keyset-paginated platform-wide assignment queue with filters |
| `GET` | `/operations/assignments/:assignmentId` | `moderator`, `staff` | 200 | Assignment detail (staff scoped to own assignments) |
| `PATCH` | `/operations/assignments/:assignmentId` | `moderator` | 200 | Update assignment metadata (`priority`, schedule window, `due_at`, `notes`) |
| `POST` | `/operations/assignments/:assignmentId/cancel` | `moderator` | 200 | Cancel an assignment and record audit event |
| `GET` | `/operations/assignments/:assignmentId/events` | `moderator`, `staff` | 200 | Keyset-paginated `assignment_events` audit trail |
| `POST` | `/operations/assignments/:assignmentId/accept` | `staff` | 200 | Staff accepts an assigned task |
| `POST` | `/operations/assignments/:assignmentId/decline` | `staff` | 200 | Staff declines an assigned task (notifies moderator) |
| `POST` | `/operations/assignments/:assignmentId/start` | `staff` | 200 | Staff marks task in progress |
| `POST` | `/operations/assignments/:assignmentId/complete` | `staff` | 200 | Staff marks task completed |
| `POST` | `/operations/assignments/:assignmentId/no-show` | `staff` | 200 | Staff reports a no-show (notifies moderator) |

---

## 2. Staff Directory & Schedules (`internal/schedules`)

| Method | Path | Roles | Status | Description |
| --- | --- | --- | :---: | --- |
| `GET` | `/operations/staff` | `moderator` | 200 | List staff directory (`v_moderator_staff_directory`, keyset paginated) |
| `GET` | `/operations/staff/:staffId` | `moderator` | 200 | Staff member directory detail |
| `GET` | `/operations/staff/:staffId/schedule` | `moderator` | 200 | Schedule window and booked assignments for a given staff member |
| `GET` | `/operations/me/schedule` | `staff` | 200 | Authenticated staff member's own schedule window |

---

## 3. `OperationsFacade` (`src/modules/operations/operations.facade.ts`)

Read-only cross-module contract (assignments are created by atomic domain SQL functions):
- `getAssignmentSummary(assignmentId)`
- `listStaffAssignments(query)`
- `getStaffAvailability(query)`

---

## 4. Notifications Integration

Assignment mutations (`update`, `cancel`, `decline`, `no-show`) emit decoupled `EventEmitter2` events (`ASSIGNMENT_UPDATED`, `ASSIGNMENT_CANCELLED`, `ASSIGNMENT_DECLINED`, `ASSIGNMENT_NO_SHOW`) consumed by `Platform/notifications` (see [Notifications_Endpoints.md](./Notifications_Endpoints.md)).

## Endpoint Summary

| Sub-module | Endpoints | Roles |
| --- | :---: | --- |
| `internal/assignments` | 13 | `moderator`, `staff` |
| `internal/schedules` | 4 | `moderator` (3), `staff` (1) |
| **Total** | **17** | |
