# Nuzulna — Properties Verification & Moderator Assignment Flow

This document describes the end-to-end flow for:
1. **Landlord** creating an apartment verification request.
2. **Moderator** browsing pending verification requests and dispatching a field staff assignment.

Read alongside [Properties_Endpoints.md](Properties_Endpoints.md) and [Operations_Design.md](Operations_Design.md).

---

## 1. Overview & Module Ownership

- **Owning Module:** `Properties` (`src/modules/properties/internal/verification/`) owns `verification_requests` and `apartment_verifications`.
- **Supporting Engine:** `Operations` (`src/modules/operations/`) owns `staff_assignments` and `assignment_events`.
- **Dependency Direction:** `Properties -> Operations` via `OperationsFacade` (strictly acyclic; `Operations` never imports `Properties`).
- **Key Database Constraints:**
  - `verification_requests.assignment_id` is `UNIQUE` (`uq_verification_requests_assignment`) and references `staff_assignments.assignment_id`.
  - At most **one open** (`status IN ('pending', 'assigned')`) verification request may exist per apartment at a time.
  - `apartment_verifications.request_id` is the Primary Key (`1:1` with `verification_requests`) and is inserted **only** when an inspection passes (`result = 'passed'`).

```mermaid
sequenceDiagram
    autonumber
    actor Landlord
    participant Prop as Properties (verification)
    actor Moderator
    participant Ops as Operations (staff & assignments)
    actor Staff as Field Staff

    Landlord->>Prop: POST /api/v1/apartments/:apartmentId/verification-requests
    Prop-->>Landlord: 201 Created (status = pending, assignment_id = null)

    Moderator->>Prop: GET /api/v1/moderation/verification-requests?status=pending
    Prop-->>Moderator: Pending verification requests list

    Moderator->>Ops: GET /api/v1/operations/staff?concern_code=verification
    Ops-->>Moderator: Active field staff ordered by workload

    Moderator->>Prop: POST /api/v1/moderation/verification-requests/:requestId/assign
    Prop->>Ops: OperationsFacade.createAssignment(concern_code='verification', tx)
    Ops-->>Prop: StaffAssignmentSummary (assignment_id)
    Prop-->>Moderator: 200 OK (status = assigned, assignment_id set)

    Staff->>Ops: POST /api/v1/operations/assignments/:assignmentId/accept & start
    Staff->>Prop: POST /api/v1/staff/verification-requests/:requestId/verify (or /reject)
```

---

## 2. Flow 1 — Landlord Creating a Verification Request

### Preconditions
- Caller is an authenticated `landlord` with `account_status = 'active'`.
- Caller owns the target apartment (`apartments.landlord_id = actor.userId`).
- Apartment inventory is prepared (`apartments`, `rooms`, `apartment_photos`, `apartment_amenities`).
- No open (`pending` or `assigned`) `verification_requests` row already exists for that `apartment_id`.

### Step-by-Step Flow

```mermaid
flowchart TD
    A([Active Landlord]) --> B["Prepare Apartment Inventory<br/>POST /apartments, /photos, /rooms, /amenities"]
    B --> C["Submit Request<br/>POST /api/v1/apartments/:apartmentId/verification-requests"]
    C --> D{"Owns apartment &<br/>no open request?"}
    D -->|No| E["403 / 404 / 409 Conflict"]
    D -->|Yes| F["Insert verification_requests<br/>status = 'pending', assignment_id = NULL"]
    F --> G(["201 Created"])
```

1. **Submit Request:**
   - `POST /api/v1/apartments/:apartmentId/verification-requests`
   - Body: `{ requested_date?: string (ISO-8601), notes?: string }`
2. **Backend Validation:**
   - `JwtAuthGuard` + `RolesGuard('landlord')` verify active landlord role.
   - Verify `apartments` row exists (`404 APARTMENT_NOT_FOUND` if missing) and `landlord_id === actor.userId` (`403 FORBIDDEN` if not owner).
   - Check for an existing open request (`status IN ('pending', 'assigned')`) on `apartment_id` (`409` if one exists).
3. **Persistence:**
   - Insert into `verification_requests` with `status = 'pending'`, `assignment_id = NULL`, `requested_date`, and `notes`.
4. **Response & Follow-Up:**
   - Returns `201 Created` with the created `verification_requests` record.
   - Landlord can track status via `GET /api/v1/apartments/:apartmentId/verification-requests` or `GET /api/v1/verification-requests/:requestId`, or withdraw an open request via `POST /api/v1/verification-requests/:requestId/cancel` (which also cancels any linked `staff_assignments` via `OperationsFacade`).

### Error Matrix (Flow 1)

| HTTP | Condition |
| :--- | :--- |
| `400` | Invalid `apartmentId` or request body (`requested_date` / `notes`) |
| `403` | Caller is not a `landlord` or does not own the apartment |
| `404` | Apartment not found |
| `409` | An open (`pending` or `assigned`) verification request already exists for this apartment |

---

## 3. Flow 2 — Moderator Getting Verification Requests & Creating an Assignment

### Step-by-Step Flow

```mermaid
sequenceDiagram
    autonumber
    actor Moderator
    participant Prop as Properties (verification)
    participant Ops as Operations (schedules & facade)
    participant DB as PostgreSQL (prisma.$transaction)

    Moderator->>Prop: GET /api/v1/moderation/verification-requests?status=pending
    Prop-->>Moderator: Page of pending requests (keyset on created_at, id)

    opt Inspect apartment before dispatch
        Moderator->>Prop: GET /api/v1/apartments/:apartmentId
        Prop-->>Moderator: Apartment details, photos, rooms, amenities
    end

    Moderator->>Ops: GET /api/v1/operations/staff?concern_code=verification
    Ops-->>Moderator: Active field staff (no HR fields)

    opt Check staff calendar
        Moderator->>Ops: GET /api/v1/operations/staff/:staffId/schedule?from=...&to=...
        Ops-->>Moderator: Scheduled slots in window
    end

    Moderator->>Prop: POST /api/v1/moderation/verification-requests/:requestId/assign
    Prop->>DB: BEGIN TRANSACTION
    Prop->>DB: Verify verification_requests.status === 'pending'
    Prop->>Ops: OperationsFacade.createAssignment(input, tx)
    Ops->>DB: Validate active field staff & no schedule overlap
    Ops->>DB: INSERT staff_assignments + assignment_events (created)
    Ops-->>Prop: StaffAssignmentSummary
    Prop->>DB: UPDATE verification_requests SET assignment_id, status = 'assigned'
    Prop->>DB: COMMIT
    Prop-->>Moderator: 200 OK (assigned request + assignment_id)
```

1. **Browse Pending Verification Queue (`Properties`):**
   - Moderator calls `GET /api/v1/moderation/verification-requests?status=pending` (supports `apartment_id`, `created_from`, `created_to`, and keyset pagination on `(created_at, id)`).
   - Optionally inspects the apartment's photos, rooms, and amenities via `GET /api/v1/apartments/:apartmentId` (`@Roles('landlord', 'staff', 'moderator', 'admin')`).
2. **Select Eligible Field Staff (`Operations` — Live on `trunk`):**
   - Moderator calls `GET /api/v1/operations/staff?concern_code=verification` (optionally with `available_start` & `available_end` ISO timestamps).
   - `Operations` filters `v_moderator_staff_directory` to `staff_status = 'active'`, `account_status = 'active'`, and `staff_type = 'field'` (required for `concern_code = 'verification'`), excluding HR fields (`salary`, `hire_date`, `national_id`).
   - Moderator can optionally inspect a staff member's calendar via `GET /api/v1/operations/staff/:staffId/schedule?from=...&to=...`.
3. **Create & Link Assignment Atomically (`Properties -> OperationsFacade`):**
   - Moderator calls `POST /api/v1/moderation/verification-requests/:requestId/assign` with:
     ```json
     {
       "staff_id": "18",
       "priority": "high",
       "scheduled_start": "2026-12-12T10:00:00.000Z",
       "scheduled_end": "2026-12-12T11:30:00.000Z",
       "due_at": "2026-12-12T16:00:00.000Z",
       "notes": "Verify room count and photos"
     }
     ```
   - Inside `prisma.$transaction`:
     1. `Properties` verifies `verification_requests` exists (`404`) and `status === 'pending'` (`422` otherwise).
     2. `Properties` calls `OperationsFacade.createAssignment({ staffId, concernCode: 'verification', assignedByModId: actor.userId, actorUserId: actor.userId, priority, scheduledStart, scheduledEnd, dueAt, notes }, tx)`.
     3. `Operations` validates that the target staff member is active (`400 STAFF_INACTIVE`), has `staff_type === 'field'` (`400 STAFF_TYPE_MISMATCH`), and has no overlapping scheduled slot (`409 STAFF_SCHEDULE_CONFLICT`), then inserts `staff_assignments` (`work_status = 'assigned'`) and `assignment_events` (`event_type = 'created'`).
     4. `Properties` updates `verification_requests` in the same transaction: `assignment_id = assignment.assignmentId`, `status = 'assigned'`, `updated_at = now()`.
4. **Alternative Pre-Inspection Rejection:**
   - If the request is invalid before dispatch, the moderator can reject it directly via `POST /api/v1/staff/verification-requests/:requestId/reject` (`{ reason }`), setting `status = 'cancelled'` and `cancel_reason = reason` without creating a `staff_assignments` or `apartment_verifications` row.

### Error Matrix (Flow 2)

| HTTP | Condition |
| :--- | :--- |
| `400` | Invalid payload, `STAFF_INACTIVE`, or `STAFF_TYPE_MISMATCH` (non-`field` staff) |
| `403` | Caller is not an active `moderator` or `admin` |
| `404` | Verification request or target `staff_id` not found |
| `409` | `STAFF_SCHEDULE_CONFLICT` (overlapping `scheduled_start`..`scheduled_end`) |
| `422` | Verification request is not in `pending` status |

---

## 4. Downstream Handoff (After Assignment)

Once assigned, the field staff member executes the task through `Operations` (`POST /api/v1/operations/assignments/:assignmentId/accept` → `start`) and records the inspection outcome through `Properties`:
- **Pass:** `POST /api/v1/staff/verification-requests/:requestId/verify` inserts `apartment_verifications` (`result = 'passed'`), sets `verification_requests.status = 'completed'`, and completes the `staff_assignments` work order via `OperationsFacade`.
- **Reject:** `POST /api/v1/staff/verification-requests/:requestId/reject` sets `verification_requests.status = 'cancelled'` (`cancel_reason` set, no `apartment_verifications` row) and closes the `staff_assignments` work order via `OperationsFacade`.
