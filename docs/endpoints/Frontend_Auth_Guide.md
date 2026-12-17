# Frontend Authentication Integration Guide

This guide explains how the frontend team should integrate with the **Nuzulna Backend** registration, email verification, login, password reset, token refresh, logout, and active session management endpoints alongside [openapi.yml](../openapi.yml).

---

## 1. Base URL, CORS & Environments

| Item | Value | Notes |
| :--- | :--- | :--- |
| **API Base Prefix** | `/api/v1` | Example local base URL: `http://127.0.0.1:3000/api/v1` |
| **Swagger UI** | `/api/docs` | Available in non-production environments (`http://127.0.0.1:3000/api/docs`) |
| **CORS Origin** | `FRONTEND_URL` | Backend defaults to `http://localhost:5173` with `credentials: true` |
| **Allowed Headers** | `Content-Type`, `Authorization`, `X-Request-Id` | `X-Request-Id` is exposed back on responses for support/debugging |
| **Cookie Scope** | `Path=/api/v1/auth`, `HttpOnly`, `SameSite=Lax` | `Secure` is enabled automatically when `NODE_ENV=production` |

> [!IMPORTANT]
> **Always send `credentials: 'include'` (Fetch) / `withCredentials: true` (Axios) on auth and session-revocation calls that set, read, or clear cookies:**
> `POST /auth/verify-email`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/reset-password`, `DELETE /me/sessions/:sessionId`, and `DELETE /me/sessions` set or clear `HttpOnly` cookies (`session_id` and `refresh_token`). Without `credentials: 'include'`, the browser ignores `Set-Cookie` and omits cookies on refresh/logout.

> [!NOTE]
> **Production Hosting (`SameSite=Lax`):** Deploy the frontend and API under the **same site** (for example `app.nuzulna.com` + `api.nuzulna.com`, or proxy `/api/*` under the frontend origin). Hosting them on completely different root domains will cause browsers to withhold `SameSite=Lax` cookies on `POST /auth/refresh`.

---

## 2. Token & Session Architecture (How the Frontend Should Store Auth)

The backend uses a **two-token hybrid model**:

1. **Short-lived JWT `access_token` (`15` min default):**
   - Returned in the JSON response body of `verify-email`, `login`, and `refresh`.
   - Embeds `{ sub, user_id, session_id, roles }` so the backend can identify the active session (`is_current` in `GET /me/sessions`) and the frontend can read `roles` to decide which UI tabs to show.
   - **Store in JavaScript memory only** (React state / Zustand / memory variable) — **do not** store it in `localStorage` or `sessionStorage`.
   - Enforced globally by `JwtAuthGuard` on all non-public endpoints. Attach it on protected API calls with:
     ```http
     Authorization: Bearer <access_token>
     ```
2. **Long-lived `session_id` & `refresh_token` (`30` days default):**
   - Returned **only** via `HttpOnly` `Set-Cookie` headers (`Path=/api/v1/auth`).
   - Frontend JavaScript cannot and does not read them (`document.cookie` stays empty).
   - `POST /auth/refresh` automatically rotates `refresh_token` on every call (the previous refresh token becomes invalid immediately).

> [!TIP]
> **OpenAPI Note for `/auth/refresh` and `/auth/logout`:**
> `docs/openapi.yml` lists an optional `SessionCredentialsDto` request body (`refresh_token`, `session_id`) strictly as a fallback for non-browser clients. **Browser frontends must omit the body (or send `{}`) and rely on `credentials: 'include'`.**

---

## 3. End-to-End Auth Flows

```mermaid
flowchart TD
    START([User Opens App]) --> BOOT["On app boot: POST /auth/refresh<br/>(credentials: 'include', empty body)"]
    BOOT -->|200 OK| AUTHED["Save access_token + user in memory"]
    BOOT -->|401 INVALID_OR_EXPIRED_SESSION| GUEST["User is logged out"]

    GUEST --> CHOICE{New user or existing?}
    CHOICE -->|Standard User| REG["POST /auth/register"]
    CHOICE -->|Landlord| REG_L["POST /auth/register/landlord"]
    REG --> OTP_UI["Show 6-digit OTP screen"]
    REG_L --> OTP_UI

    OTP_UI -->|Submit code| VERIFY["POST /auth/verify-email<br/>(credentials: 'include')"]
    OTP_UI -->|Expired / lost| RESEND["POST /auth/resend-otp"]
    RESEND --> OTP_UI
    VERIFY -->|200 OK| AUTHED

    CHOICE -->|Sign in| LOGIN["POST /auth/login<br/>(credentials: 'include')"]
    LOGIN -->|200 OK| AUTHED
    LOGIN -->|403 EMAIL_NOT_VERIFIED| OTP_UI

    GUEST -->|Forgot password| FORGOT["POST /auth/forgot-password"]
    FORGOT --> RESET_PAGE["User opens frontend /reset-password?token=..."]
    RESET_PAGE --> RESET["POST /auth/reset-password"]
    RESET -->|204 No Content| LOGIN

    AUTHED -->|Access token expires / 401| REFRESH["Single-flight POST /auth/refresh<br/>(credentials: 'include')"]
    REFRESH -->|200 OK| AUTHED
    REFRESH -->|401| GUEST
    AUTHED -->|Sign out| LOGOUT["POST /auth/logout<br/>(credentials: 'include')"]
    LOGOUT --> GUEST
```

### App Startup ("Silent Login")
Because `access_token` lives only in memory, a page reload clears it while the `HttpOnly` cookies stay in the browser:
1. On app mount, call `POST /api/v1/auth/refresh` with `credentials: 'include'`.
2. If `200`, store `access_token` and `user` in memory and treat the user as authenticated.
3. If `401`, the user has no active session — treat them as a guest (do not show an error toast on startup).

### Concurrent `401` Refresh Lock (Important!)
Because `refresh_token` is **rotated on every refresh**, two parallel API calls hitting `401` and each triggering `POST /auth/refresh` independently will race: the first succeeds and invalidates the old token, and the second fails with `401`.
- Maintain **one shared in-flight refresh `Promise`** in your HTTP client so concurrent `401` responses await the same `POST /auth/refresh` call and then retry with the new `access_token`.

---

## 4. Endpoint Reference

### Shared `user` Object (`AuthUser`)
Returned by `verify-email`, `login`, and `refresh`:

```json
{
  "user_id": "42",
  "user_name": "mohamed95",
  "email": "mohamed@example.com",
  "role_type": "standard",
  "account_status": "incomplete_profile"
}
```

- `role_type`: `"standard" | "landlord" | "staff" | "moderator" | "admin"`
- `account_status`: `"pending_verification" | "incomplete_profile" | "active" | "suspended" | "deactivated"`

---

### 4.1 `POST /api/v1/auth/register`
Registers a standard user (`role_type: "standard"`, `account_status: "pending_verification"`) and triggers a 6-digit OTP email.

- **Credentials cookie needed:** No
- **Request Body:**
  - `user_name` (`string`, trimmed, `3–50` chars, no whitespace `/^\S+$/`, case-insensitive unique)
  - `email` (`string`, trimmed, lowercased, valid email, max `255`)
  - `national_id` (`string`, trimmed, 14-digit Egyptian national ID matching `/^[23]\d{13}$/` with a valid non-future birth date, unique)
  - `password` (`string`, `8–128` chars)
- **Response (`201 Created`):**
  ```json
  {
    "user_id": "42",
    "user_name": "mohamed95",
    "email": "mohamed@example.com",
    "role_type": "standard",
    "account_status": "pending_verification",
    "created_at": "2026-12-01T12:00:00.000Z"
  }
  ```
- **Errors:** `400 VALIDATION_ERROR`, `409 EMAIL_ALREADY_EXISTS`, `409 USERNAME_ALREADY_EXISTS`, `409 NATIONAL_ID_ALREADY_EXISTS`

---

### 4.2 `POST /api/v1/auth/register/landlord`
Registers a landlord user (`role_type: "landlord"`, `account_status: "pending_verification"`) and landlord record, then triggers a 6-digit OTP email.

- **Credentials cookie needed:** No
- **Request Body:** All `register` fields plus:
  - `owner_type`: `"individual" | "agency"` (required)
  - `business_phone` (`string`, trimmed, `7–20` chars, required)
  - `business_name` (`string`, trimmed, `2–150` chars — **required when `owner_type === "agency"`**)
  - `registration_no` (`string`, trimmed, `2–64` chars, optional)
  - `about` (`string`, trimmed, max `2000` chars, optional)
- **Response (`201 Created`):** `RegisterResponseDto` fields + `landlord_id` (matches `user_id`) and `owner_type`.
- **Errors:** `400 VALIDATION_ERROR`, `409 EMAIL_ALREADY_EXISTS`, `409 USERNAME_ALREADY_EXISTS`, `409 NATIONAL_ID_ALREADY_EXISTS`, `409 REGISTRATION_NO_ALREADY_EXISTS`

---

### 4.3 `POST /api/v1/auth/verify-email`
Verifies the 6-digit OTP (15-min default TTL), transitions `account_status` from `pending_verification` to `incomplete_profile`, and immediately signs the user in.

- **Credentials cookie needed:** **Yes (`credentials: 'include'`)**
- **Request Body:** `{ "email": "mohamed@example.com", "otp": "123456" }` (`otp` must match `/^\d{6}$/`)
- **Response (`200 OK`):** Sets `HttpOnly` `session_id` and `refresh_token` cookies, and returns:
  ```json
  {
    "access_token": "<jwt>",
    "user": {
      "user_id": "42",
      "user_name": "mohamed95",
      "email": "mohamed@example.com",
      "role_type": "standard",
      "account_status": "incomplete_profile"
    },
    "verified_at": "2026-12-01T12:05:00.000Z"
  }
  ```
- **Errors:** `400 VALIDATION_ERROR`, `401 INVALID_OR_EXPIRED_OTP`, `404 USER_NOT_FOUND`, `409 ACCOUNT_ALREADY_VERIFIED`

---

### 4.4 `POST /api/v1/auth/resend-otp`
Invalidates previous unconsumed verification OTPs and issues a fresh 6-digit OTP.

- **Credentials cookie needed:** No
- **Request Body:** `{ "email": "mohamed@example.com" }`
- **Response (`204 No Content`)**
- **Errors:** `400 VALIDATION_ERROR`, `404 USER_NOT_FOUND`, `409 ACCOUNT_ALREADY_VERIFIED`

---

### 4.5 `POST /api/v1/auth/login`
Authenticates email + password. Locks the account temporarily for `15` minutes (`LOGIN_LOCK_MINUTES`) after `5` consecutive failed attempts (`LOGIN_MAX_FAILED_ATTEMPTS`).

- **Credentials cookie needed:** **Yes (`credentials: 'include'`)**
- **Request Body:** `{ "email": "mohamed@example.com", "password": "Password123!" }`
- **Response (`200 OK`):** Sets `HttpOnly` `session_id` and `refresh_token` cookies, and returns `{ access_token, user, logged_in_at }`.
- **Errors:** `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS`, `403 EMAIL_NOT_VERIFIED`, `403 ACCOUNT_LOCKED`, `403 ACCOUNT_UNAVAILABLE`

---

### 4.6 `POST /api/v1/auth/forgot-password`
Requests a password-reset email for eligible accounts (`incomplete_profile` or `active`). Always returns `204` so callers cannot enumerate whether an email exists.

- **Credentials cookie needed:** No
- **Request Body:** `{ "email": "mohamed@example.com" }`
- **Response (`204 No Content`)**
- **Frontend Route Requirement:** The emailed link points to `${FRONTEND_URL}/reset-password?token=<raw_token>`. Build a `/reset-password` route that reads `token` from the query string and submits it to `POST /auth/reset-password`.

---

### 4.7 `POST /api/v1/auth/reset-password`
Consumes the reset token, updates the password, clears any login lockout, revokes all active sessions, and sends `Set-Cookie` headers clearing `session_id` and `refresh_token`.

- **Credentials cookie needed:** **Yes (`credentials: 'include'`)** so the browser processes the `Set-Cookie` clear headers
- **Request Body:** `{ "token": "<raw_token_from_url>", "new_password": "NewPassword123!" }` (`new_password` `8–128` chars)
- **Response (`204 No Content`)** — clear any in-memory `access_token` / `user` and redirect user to the login page.
- **Errors:** `400 VALIDATION_ERROR`, `401 INVALID_OR_EXPIRED_RESET_TOKEN`, `403 PASSWORD_RESET_UNAVAILABLE`

---

### 4.7.1 `POST /api/v1/auth/change-password`
Changes the authenticated user's password after verifying `current_password`, clears any login lockout, revokes all active sessions, and sends `Set-Cookie` headers clearing `session_id` and `refresh_token`.

- **Auth:** Bearer JWT (`Authorization: Bearer <access_token>`)
- **Credentials cookie needed:** **Yes (`credentials: 'include'`)** so the browser processes the `Set-Cookie` clear headers
- **Request Body:** `{ "current_password": "OldPassword123!", "new_password": "NewPassword456!" }` (`new_password` `8–128` chars, must differ from `current_password`)
- **Response (`204 No Content`)** — clear any in-memory `access_token` / `user` and redirect user to `/login`.
- **Errors:** `400 VALIDATION_ERROR`, `400 PASSWORD_LOGIN_UNAVAILABLE`, `401 INVALID_CURRENT_PASSWORD`, `403 ACCOUNT_UNAVAILABLE`, `409 PASSWORD_CHANGE_CONFLICT`

---

### 4.8 `POST /api/v1/auth/refresh`
Rotates the `HttpOnly` refresh cookie and issues a fresh `access_token` + updated `user` snapshot.

- **Credentials cookie needed:** **Yes (`credentials: 'include'`)**
- **Request Body:** Empty (`{}` or omitted for browser clients)
- **Response (`200 OK`):** Sets rotated `HttpOnly` `session_id` and `refresh_token` cookies, and returns `{ access_token, user, refreshed_at }`.
- **Errors:** `401 INVALID_OR_EXPIRED_SESSION`

---

### 4.9 `POST /api/v1/auth/logout`
Revokes the active session in PostgreSQL and sends `Set-Cookie` headers clearing `session_id` and `refresh_token` (cookies are cleared even if the session was already expired or revoked).

- **Credentials cookie needed:** **Yes (`credentials: 'include'`)**
- **Request Body:** Empty (`{}` or omitted for browser clients)
- **Response (`204 No Content`)** — clear in-memory `access_token` and `user`.
- **Errors:** `401 INVALID_OR_EXPIRED_SESSION` (still clear client memory if this occurs on explicit logout).

---

### 4.10 `GET /api/v1/me/sessions`
Lists all active (non-revoked, non-expired) sessions for the authenticated user, ordered newest first. Uses `session_id` from the caller's Bearer JWT to flag the current device (`is_current: true`).

- **Auth required:** **Yes (`Authorization: Bearer <access_token>`)**
- **Credentials cookie needed:** No
- **Response (`200 OK`):**
  ```json
  {
    "sessions": [
      {
        "session_id": "11111111-1111-4111-8111-111111111111",
        "user_agent": "Mozilla/5.0 ...",
        "ip_address": "127.0.0.1",
        "is_current": true,
        "expires_at": "2026-12-31T12:00:00.000Z",
        "created_at": "2026-12-01T12:00:00.000Z"
      }
    ]
  }
  ```
- **Errors:** `401 MISSING_ACCESS_TOKEN`, `401 INVALID_ACCESS_TOKEN`, `401 INVALID_OR_EXPIRED_ACCESS_TOKEN`

---

### 4.11 `DELETE /api/v1/me/sessions/:sessionId`
Revokes a single active session belonging to the authenticated user (for example, signing out another device from the sessions list).

- **Auth required:** **Yes (`Authorization: Bearer <access_token>`)**
- **Credentials cookie needed:** **Yes (`credentials: 'include'`)** — if `sessionId` matches the caller's current session, the backend also clears `session_id` and `refresh_token` cookies.
- **Path Param:** `sessionId` (UUID)
- **Response (`204 No Content`)** — if the revoked session had `is_current: true`, clear in-memory `access_token` and `user` and redirect to login.
- **Errors:** `400 VALIDATION_ERROR`, `401 MISSING_ACCESS_TOKEN`, `401 INVALID_ACCESS_TOKEN`, `401 INVALID_OR_EXPIRED_ACCESS_TOKEN`, `404 SESSION_NOT_FOUND`

---

### 4.12 `DELETE /api/v1/me/sessions`
Revokes **all** active sessions belonging to the authenticated user ("log out of all devices") and clears `session_id` and `refresh_token` cookies on the current response.

- **Auth required:** **Yes (`Authorization: Bearer <access_token>`)**
- **Credentials cookie needed:** **Yes (`credentials: 'include'`)**
- **Response (`204 No Content`)** — clear in-memory `access_token` and `user` and redirect to login.
- **Errors:** `401 MISSING_ACCESS_TOKEN`, `401 INVALID_ACCESS_TOKEN`, `401 INVALID_OR_EXPIRED_ACCESS_TOKEN`

---

### 4.13 Profile Onboarding & Self-Service (`/me/profile*`, `/users/:userId/profile`, `/me/landlord`)

All profile endpoints require `Authorization: Bearer <access_token>`. After email verification (`account_status === "incomplete_profile"`), the first successful `PUT /api/v1/me/profile` creates the profile and a database trigger automatically transitions `account_status` from `incomplete_profile` to `active`.

| Method | Path | Role / Auth | Request / Notes | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/me/profile` | Authenticated | Fetches caller's own profile + `profile_languages` | `200 ProfileResponseDto` (`404 PROFILE_NOT_FOUND` if not created yet) |
| `PUT` | `/api/v1/me/profile` | Authenticated | Creates or replaces profile (`display_name` required, `1–100` chars; optional `first_name`, `second_name`, `about`, `location`, `workplace`, `is_public`, `ok_with_smoking`, `ok_with_pets`, `ok_with_guests`, `ok_with_late_hours`, `phone_number`, `profile_languages` max 2 from `['english', 'arabic']`). Activates `incomplete_profile → active`. | `200 ProfileResponseDto` |
| `PATCH` | `/api/v1/me/profile` | Authenticated | Partial update (at least 1 field required; nullable text/boolean fields accept `null` to clear) | `200 ProfileResponseDto` |
| `PATCH` | `/api/v1/me/profile/picture` | Authenticated | `multipart/form-data` with `file` image field (**do not** set `Content-Type: application/json`) | `200 { profile_picture_url, updated_at }` (`413 PAYLOAD_TOO_LARGE` if oversized) |
| `DELETE` | `/api/v1/me/profile/picture` | Authenticated | Clears `profile_picture_url` and removes Cloudinary asset | `204 No Content` |
| `PATCH` | `/api/v1/me/profile/housemate` | Authenticated | Body: `{ "open_to_housemates": boolean }` | `200 ProfileResponseDto` |
| `GET` | `/api/v1/users/:userId/profile` | Authenticated | Returns full `ProfileResponseDto` if `is_public === true` or caller is owner; otherwise reduced `{ user_id, display_name, is_public, profile_picture_url, rating_value }` | `200 ProfileResponseDto \| ReducedProfileResponseDto` |
| `GET` | `/api/v1/me/landlord` | `landlord` | Returns verified landlord profile (`landlord_id`, `owner_type`, `business_name`, `business_phone`, `registration_no`, `about`, timestamps) | `200 LandlordProfileResponseDto` (`404 LANDLORD_NOT_FOUND`) |

---

## 5. Standard Error Envelope & Error Codes

All error responses from `GlobalExceptionFilter` follow this JSON structure:

```json
{
  "statusCode": 409,
  "errorCode": "EMAIL_ALREADY_EXISTS",
  "message": "An account with this email already exists.",
  "details": { "field": "email" },
  "timestamp": "2026-12-01T12:00:00.000Z",
  "path": "/api/v1/auth/register",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

For `400 VALIDATION_ERROR`, `details` is an array of field issues:

```json
[
  {
    "field": "password",
    "message": "Password must be at least 8 characters.",
    "rule": "too_small"
  }
]
```

### Auth `errorCode` Handling Guide

| HTTP | `errorCode` | Endpoints | Recommended Frontend Action |
| :--- | :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | All | Map `details[].field` + `details[].message` to form inputs |
| `400` | `PASSWORD_LOGIN_UNAVAILABLE` | `/auth/change-password` | Account has no local password credentials configured |
| `401` | `INVALID_CREDENTIALS` | `/login` | Show generic *"Invalid email or password"* error |
| `401` | `INVALID_CURRENT_PASSWORD` | `/auth/change-password` | Show incorrect current password error |
| `401` | `INVALID_OR_EXPIRED_OTP` | `/verify-email` | Show OTP error and allow clicking **Resend OTP** |
| `401` | `INVALID_OR_EXPIRED_RESET_TOKEN` | `/reset-password` | Show expired-link screen with link back to **Forgot Password** |
| `401` | `INVALID_OR_EXPIRED_SESSION` | `/refresh`, `/logout` | Clear in-memory auth state and redirect to `/login` (silent on app boot) |
| `401` | `MISSING_ACCESS_TOKEN` | Protected routes (`/me/sessions`, etc.) | Trigger single-flight `POST /auth/refresh` (or redirect to `/login` if unauthenticated) |
| `401` | `INVALID_ACCESS_TOKEN` | Protected routes | Ensure `Authorization: Bearer <token>` header is formatted properly |
| `401` | `INVALID_OR_EXPIRED_ACCESS_TOKEN` | Protected routes | Run single-flight `POST /auth/refresh` and retry once; redirect to `/login` if refresh fails |
| `403` | `EMAIL_NOT_VERIFIED` | `/login` | Redirect to OTP verification screen with the user's email and offer **Resend OTP** |
| `403` | `ACCOUNT_LOCKED` | `/login` | Inform user their account is temporarily locked due to failed attempts |
| `403` | `ACCOUNT_UNAVAILABLE` | `/login`, `/auth/change-password` | Show account suspended/deactivated message |
| `403` | `PASSWORD_RESET_UNAVAILABLE` | `/reset-password` | Show password reset unavailable message |
| `404` | `USER_NOT_FOUND` | `/verify-email`, `/resend-otp` | Prompt user to check their email or register |
| `404` | `SESSION_NOT_FOUND` | `DELETE /me/sessions/:sessionId` | Refresh the sessions list (session already revoked/expired) |
| `404` | `PROFILE_NOT_FOUND` | `/me/profile*`, `/users/:userId/profile` | Redirect to profile onboarding (`PUT /me/profile`) if calling `/me/profile` |
| `404` | `LANDLORD_NOT_FOUND` | `GET /me/landlord` | Show landlord record missing state |
| `409` | `EMAIL_ALREADY_EXISTS` | `/register`, `/register/landlord` | Highlight `email` field (`details.field === "email"`) |
| `409` | `USERNAME_ALREADY_EXISTS` | `/register`, `/register/landlord` | Highlight `user_name` field (`details.field === "user_name"`) |
| `409` | `NATIONAL_ID_ALREADY_EXISTS` | `/register`, `/register/landlord` | Highlight `national_id` field (`details.field === "national_id"`) |
| `409` | `REGISTRATION_NO_ALREADY_EXISTS` | `/register/landlord` | Highlight `registration_no` field (`details.field === "registration_no"`) |
| `409` | `PHONE_NUMBER_ALREADY_EXISTS` | `PUT/PATCH /me/profile` | Highlight `phone_number` field (`details.field === "phone_number"`) |
| `409` | `ACCOUNT_ALREADY_VERIFIED` | `/verify-email`, `/resend-otp` | Prompt user to sign in instead |
| `409` | `PASSWORD_CHANGE_CONFLICT` | `/auth/change-password` | Account state or credentials changed concurrently; prompt user to retry |
| `429` | `RATE_LIMIT_EXCEEDED` | All (strictest on `/auth/*` & uploads) | Respect `Retry-After` header and show cooldown message |

---

## 6. Minimal TypeScript Client Example (`fetch`)

```ts
const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:3000/api/v1';

let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) {
        accessToken = null;
        return null;
      }
      const data = (await res.json()) as { access_token: string };
      accessToken = data.access_token;
      return accessToken;
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const send = (token: string | null) =>
    fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });

  let res = await send(accessToken);
  if (res.status === 401) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      res = await send(newToken);
    }
  }
  return res;
}
```

---

## 7. Current Development Notes & Remaining Backend Work

Keep these current implementation boundaries in mind during integration:

1. **Random 6-Digit OTP & SMTP Email Delivery:** Registration (`/auth/register`, `/auth/register/landlord`), OTP resend (`/auth/resend-otp`), and password reset (`/auth/forgot-password`) generate cryptographically random 6-digit numeric OTPs / reset tokens and dispatch real emails via `SmtpVerificationEmailAdapter` (`MailerService`) whenever `MAIL_HOST` is configured (`MAIL_HOST` is required in `NODE_ENV=production`). In `NODE_ENV=development` without `MAIL_HOST`, `DevVerificationEmailAdapter` prints the OTP and `resetUrl` to the **backend server logs** instead of sending a real email.
2. **Global JWT Auth, `RolesGuard` & Profile Endpoints Active:** Global `JwtAuthGuard`, `RolesGuard` (with live DB role/status checks for `admin`, `moderator`, `staff`), `/me/sessions` (`GET`, `DELETE /:sessionId`, `DELETE`), `/me/profile*`, `/users/:userId/profile`, and `/me/landlord` endpoints are live on `trunk`. Completing `PUT /me/profile` activates `incomplete_profile` accounts to `active`.
3. **Remaining Pending Auth Endpoints:** Username/email availability (`GET /users/check`), `PATCH /auth/email`, and Google OAuth (`/auth/oauth/google`, `/me/oauth/*`) are not implemented yet.
