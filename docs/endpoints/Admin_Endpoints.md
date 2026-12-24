# Nuzulna — Admin API Reference

> **Status:** Live — matches `src/modules/admin/internal/management/management.controller.ts` (20 routes) and `src/modules/admin/internal/dashboard/dashboard.controller.ts` (4 routes).

## Base URL & Authorization

- Base prefix: `/api/v1/admin`
- **Every endpoint** enforces `@Roles('admin')` and Bearer JWT authentication (`@ApiBearerAuth('JWT-auth')`).
- `admins.permissions` and the `admin_permission` enum were dropped in `20261220001500`; all active admin rows share uniform super-admin privileges.
- `Admin` sits at the top of the dependency DAG (`identity`, `operations`, `properties`, `rentals`, `discovery`, `reviews`) and owns no base tables.

---

## 1. Users, Role Provisioning & Amenities (`internal/management`)

| Method | Path | Status | Description |
| --- | --- | :---: | --- |
| `GET` | `/admin/users` | 200 | List and filter all users (keyset paginated) |
| `GET` | `/admin/users/:userId` | 200 | Get detailed user account record |
| `PATCH` | `/admin/users/:userId` | 200 | Edit core `users` fields |
| `PATCH` | `/admin/users/:userId/status` | 200 | Change account status (cannot restrict self or last active admin) |
| `DELETE` | `/admin/users/:userId` | 204 | Permanently delete a user (blocked if restricting records exist, self, or last active admin) |
| `DELETE` | `/admin/users/:userId/lockout` | 204 | Clear failed login attempts and unlock account |
| `POST` | `/admin/staff` | 201 | Create a staff account (active immediately) |
| `GET` | `/admin/staff` | 200 | List staff members (`v_admin_staff_overview`, keyset paginated) |
| `PATCH` | `/admin/staff/:staffId` | 200 | Update staff details |
| `DELETE` | `/admin/staff/:staffId` | 204 | Offboard staff member (set status to `inactive`) |
| `POST` | `/admin/moderators` | 201 | Create a moderator account (active immediately) |
| `GET` | `/admin/moderators` | 200 | List moderators |
| `PATCH` | `/admin/moderators/:moderatorId` | 200 | Update moderator permission flags (`can_assign_staff`, `can_verify_apartments`, `can_moderate_listings`) |
| `DELETE` | `/admin/moderators/:moderatorId` | 204 | Revoke moderator role and revert user to `standard` |
| `POST` | `/admin/admins` | 201 | Create a super-admin account (active immediately) |
| `GET` | `/admin/admins` | 200 | List super-admin accounts |
| `DELETE` | `/admin/admins/:adminId` | 204 | Demote an admin to `standard` (cannot demote self or last active admin) |
| `POST` | `/admin/amenities` | 201 | Create a catalog amenity (delegated to `PropertiesFacade.createAmenity`) |
| `PATCH` | `/admin/amenities/:amenityId` | 200 | Update a catalog amenity (delegated to `PropertiesFacade.updateAmenity`) |
| `DELETE` | `/admin/amenities/:amenityId` | 204 | Delete a catalog amenity (`409` if still referenced by apartments) |

---

## 2. Dashboard KPIs & Reports (`internal/dashboard`)

Backed by PostgreSQL views (`v_admin_dashboard_kpis`, `v_admin_signups_by_day`) and reporting SQL functions introduced in `20261217160000_admin_dashboard_and_reports_functions`:

| Method | Path | Status | Description |
| --- | --- | :---: | --- |
| `GET` | `/admin/dashboard/stats` | 200 | Platform-wide aggregated KPIs and previews |
| `GET` | `/admin/reports/properties-by-city` | 200 | Apartments, listings, contracts, rent, and ratings grouped by city and neighborhood |
| `GET` | `/admin/reports/staff-performance` | 200 | Staff assignment workload and completion rates grouped by staff member |
| `GET` | `/admin/reports/landlord-revenue` | 200 | Landlord inventory, active contracts, monthly rent, and ratings |

---

## Endpoint Summary

| Sub-module | Endpoints | Auth |
| --- | :---: | --- |
| `internal/management` | 20 | `@Roles('admin')` |
| `internal/dashboard` | 4 | `@Roles('admin')` |
| **Total** | **24** | |
