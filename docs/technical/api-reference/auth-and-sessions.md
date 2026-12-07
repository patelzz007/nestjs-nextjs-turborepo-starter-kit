---
title: "API reference — Auth, sessions and account security"
description: "Login, signup, email verification, password reset, two-factor authentication, MFA recovery, sessions, impersonation and support access."
order: 2
author: "Generated from the OpenAPI export"
category: "API reference"
date: 1791072000000
lastUpdated: 1793145600000
editedAt: 1793145600000
coverImage: "/images/covers/technical/api-reference/auth-and-sessions.webp"
tags: ["api", "reference", "generated"]
---

<!-- GENERATED FILE — do not edit. Source: docs/generated/openapi.json + apps/api controller decorators + docs/generated/api-samples.json. Regenerate: pnpm tools docs:api -->

# API reference — Auth, sessions and account security

Login, signup, email verification, password reset, two-factor authentication, MFA recovery, sessions, impersonation and support access.

How these endpoints fit together: [Account security guide](../../user-guide/10-account-and-security.md). Conventions shared by every endpoint (envelope, auth, errors, pagination): [API reference overview](./README.md).

## Auth

### GET /api/v1/auth/2fa/backup-codes/remaining

Count unused backup codes for the authenticated user

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `TwoFactorController_getBackupCodesRemaining` · [source](../../../apps/api/src/contexts/identity/presentation/http/two-factor.controller.ts)

**Response 200 OK** (`application/json`) — Unused backup code count

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.remaining` | integer | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as david.lee@example.com (web app).

```http
GET /api/v1/auth/2fa/backup-codes/remaining
X-Client-Type: web
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "remaining": 8
  },
  "meta": {
    "correlationId": "6_q2FrwPvafQFMzW06DF0",
    "timestamp": 1793190844180
  }
}
```

### POST /api/v1/auth/2fa/enable

Confirm 2FA enrollment with a TOTP code

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — User can enable their own 2FA.
- Rate limit: 5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `TwoFactorController_enableTwoFactor` · [source](../../../apps/api/src/contexts/identity/presentation/http/two-factor.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `token` | string | yes | exactly 6 characters; pattern `^\d{6}$` |

**Response 200 OK** (`application/json`) — 2FA enabled

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as henry.moore@example.com (web app).

```http
POST /api/v1/auth/2fa/enable
X-Client-Type: web
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{
  "token": "<redacted: one-time secret>"
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "Two-factor authentication enabled successfully"
  },
  "meta": {
    "correlationId": "w9H02YdvfF9ZpabW0x2Y-",
    "timestamp": 1793190846438
  }
}
```

### POST /api/v1/auth/2fa/rotate

Rotate 2FA after confirming password and current TOTP or backup code

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — User can rotate their own 2FA.
- Rate limit: 5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `TwoFactorController_rotateTwoFactor` · [source](../../../apps/api/src/contexts/identity/presentation/http/two-factor.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `backupCode` | string | no | exactly 16 characters; pattern `^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{16}$` |
| `password` | string | yes | at least 1 characters |
| `token` | string | no | exactly 6 characters; pattern `^\d{6}$` |

**Response 200 OK** (`application/json`) — New TOTP secret, QR code, otpauth:// key URI and backup codes

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.backupCodes` | string[] | yes | 10–10 items |
| `data.otpAuthUrl` | string | yes | at most 2048 characters; pattern `^otpauth:\/\/` |
| `data.qrCodeDataUrl` | string | yes | at least 1 characters |
| `data.secret` | string | yes | at least 1 characters |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as henry.moore@example.com (web app).

```http
POST /api/v1/auth/2fa/rotate
X-Client-Type: web
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{
  "password": "Henry@123",
  "backupCode": "PGKMS6KRFXAJYJ4Q"
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "secret": "<redacted: one-time secret>",
    "qrCodeDataUrl": "<redacted: one-time secret>",
    "otpAuthUrl": "otpauth://totp/<redacted: authenticator secret>",
    "backupCodes": [
      "<redacted: one-time secret>",
      "<redacted: one-time secret>"
    ]
  },
  "meta": {
    "correlationId": "7Bbth0QONSuydrj7OHNhV",
    "timestamp": 1793190872023
  }
}
```

### POST /api/v1/auth/2fa/setup

Start 2FA enrollment: generate a pending TOTP secret, QR code and backup codes

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — User can start their own 2FA enrollment.
- Rate limit: 5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `TwoFactorController_startSetup` · [source](../../../apps/api/src/contexts/identity/presentation/http/two-factor.controller.ts)

**Request body** (`application/json`, required)

_No fields._

**Response 201 Created** (`application/json`) — TOTP secret, QR code, otpauth:// key URI and backup codes (pending until confirmed via /2fa/enable)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.backupCodes` | string[] | yes | 10–10 items |
| `data.otpAuthUrl` | string | yes | at most 2048 characters; pattern `^otpauth:\/\/` |
| `data.qrCodeDataUrl` | string | yes | at least 1 characters |
| `data.secret` | string | yes | at least 1 characters |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as henry.moore@example.com (web app).

```http
POST /api/v1/auth/2fa/setup
X-Client-Type: web
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{}
```

Response `201 Created` (application/json):

```json
{
  "success": true,
  "data": {
    "secret": "<redacted: one-time secret>",
    "qrCodeDataUrl": "<redacted: one-time secret>",
    "otpAuthUrl": "otpauth://totp/<redacted: authenticator secret>",
    "backupCodes": [
      "<redacted: one-time secret>",
      "<redacted: one-time secret>"
    ]
  },
  "meta": {
    "correlationId": "b1K320a8UqPLVoUMiOI85",
    "timestamp": 1793190846352
  }
}
```

### POST /api/v1/auth/2fa/verify-backup-code

Verify a backup code while authenticated

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- Rate limit: `THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `TwoFactorController_verifyBackupCode` · [source](../../../apps/api/src/contexts/identity/presentation/http/two-factor.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `backupCode` | string | yes | exactly 16 characters; pattern `^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{16}$` |

**Response 200 OK** (`application/json`) — Whether the backup code was valid

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.valid` | boolean | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as henry.moore@example.com (web app).

```http
POST /api/v1/auth/2fa/verify-backup-code
X-Client-Type: web
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{
  "backupCode": "NZWC4WK4BFQ88DXJ"
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "valid": true
  },
  "meta": {
    "correlationId": "-HOHFKKFeAsWub-p0Bx3U",
    "timestamp": 1793190870470
  }
}
```

### GET /api/v1/auth/admin/mfa/recovery/requests

SuperAdmin: list MFA recovery requests

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **SuperAdmin only.**
- Rate limit: 10 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `MfaRecoveryController_listRecoveryRequests` · [source](../../../apps/api/src/contexts/identity/presentation/http/mfa-recovery.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `page` | query | integer | no | Page number (1-indexed) for offset pagination |
| `limit` | query | integer | no | Page size (default 20, max 100) |
| `cursor` | query | string | no | Opaque keyset cursor from the previous response's `meta.nextCursor`. Only valid with the default sort order. |
| `sort` | query | string | no | Comma-separated sort fields, `-` prefix = descending (max 3). Sortable: requestedAt, createdAt. Default: -requestedAt |
| `filter` | query | object | no | Filters as `filter[field]=value` or `filter[field][operator]=value`. Filterable: status, userId |

**Response 200 OK** (`application/json`) — Paginated MFA recovery requests

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data` | object[] | yes |  |
| `data[].completedAt` | integer \| null | yes |  |
| `data[].id` | string (uuid) | yes |  |
| `data[].notes` | string \| null | yes |  |
| `data[].requestedAt` | integer | yes |  |
| `data[].reviewedAt` | integer \| null | yes |  |
| `data[].reviewedBy` | string (uuid) \| null | yes |  |
| `data[].scheduledUnlockAt` | integer \| null | yes |  |
| `data[].status` | "PENDING" \| "APPROVED" \| "DENIED" \| "COMPLETED" | yes |  |
| `data[].userEmail` | string | yes |  |
| `data[].userFullName` | string | yes |  |
| `data[].userId` | string (uuid) | yes |  |
| `meta.hasNext` | boolean | yes | Whether a next page exists |
| `meta.hasPrevious` | boolean | yes | Whether a previous page exists |
| `meta.limit` | integer | yes | Items per page; range 1–100 |
| `meta.nextCursor` | string \| null | yes | Opaque cursor for the next page, or null when there are no more rows |
| `meta.page` | integer | yes | Current page (1-indexed); min 1 |
| `meta.total` | integer | yes | Total rows matching the current filters |
| `meta.totalIsCapped` | boolean | no | True when `total` is a lower bound: counting stopped at the list's cap, so there are at least this many rows (page through with `nextCursor`). Absent or false: `total` is exact. |
| `meta.totalPages` | integer | yes | Total pages for the current filters and page size; min 1 |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
GET /api/v1/auth/admin/mfa/recovery/requests
X-Client-Type: admin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": [
    {
      "id": "01a18281-4425-7f01-804c-aabae0bd4c3e",
      "userId": "01a1827f-4374-73a5-b4b6-d9512a2b663a",
      "userEmail": "david.lee@example.com",
      "userFullName": "David Lee",
      "status": "PENDING",
      "requestedAt": 1793190872101,
      "reviewedBy": null,
      "reviewedAt": null,
      "scheduledUnlockAt": null,
      "completedAt": null,
      "notes": "Lost my phone"
    },
    {
      "id": "019b76da-a800-7b7f-8a2d-246a20f7cc91",
      "userId": "01a1827f-436d-762c-9572-99777d235aed",
      "userEmail": "bob.smith@example.com",
      "userFullName": "Bob Smith",
      "status": "COMPLETED",
      "requestedAt": 1792326944533,
      "reviewedBy": "01a1827f-433b-7236-8894-c37cafdb5f34",
      "reviewedAt": 1792413224533,
      "scheduledUnlockAt": 1792499624533,
      "completedAt": 1792499624533,
      "notes": "Lost authenticator device; identity verified by video call against government ID."
    }
  ],
  "meta": {
    "limit": 20,
    "total": 2,
    "page": 1,
    "totalPages": 1,
    "nextCursor": null,
    "hasNext": false,
    "hasPrevious": false,
    "correlationId": "4wnxGgXMpT_i31dDcwy5S",
    "timestamp": 1793190872178
  }
}
```

### POST /api/v1/auth/admin/mfa/recovery/review

SuperAdmin: approve or deny an MFA recovery request

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **SuperAdmin only.**
- **Permission** `UPDATE:USER`.
- **Policy** `UPDATE:USER` — SuperAdmin can review MFA recovery requests.
- Rate limit: 10 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `MfaRecoveryController_reviewRecovery` · [source](../../../apps/api/src/contexts/identity/presentation/http/mfa-recovery.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `action` | "approve" \| "deny" | yes |  |
| `notes` | string | no |  |
| `requestId` | string (uuid) | yes |  |

**Response 200 OK** (`application/json`) — Reviewed recovery request status

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |
| `data.scheduledUnlockAt` | integer | no |  |
| `data.status` | "PENDING" \| "APPROVED" \| "DENIED" \| "COMPLETED" \| "NONE" | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
POST /api/v1/auth/admin/mfa/recovery/review
X-Client-Type: admin
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{
  "requestId": "01a18281-4425-7f01-804c-aabae0bd4c3e",
  "action": "deny",
  "notes": "Identity not confirmed"
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "status": "DENIED",
    "message": "Your MFA recovery request was denied."
  },
  "meta": {
    "correlationId": "8x3w8NxYS64aOVhDxX0Om",
    "timestamp": 1793190872264
  }
}
```

### GET /api/v1/auth/admin/users

SuperAdmin: list all users with roles and lockout status

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **SuperAdmin only.**
- **Permission** `LIST:USER`.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_getAdminUsersList` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `page` | query | integer | no | Page number (1-indexed) for offset pagination |
| `limit` | query | integer | no | Page size (default 20, max 100) |
| `cursor` | query | string | no | Opaque keyset cursor from the previous response's `meta.nextCursor`. Only valid with the default sort order. |
| `sort` | query | string | no | Comma-separated sort fields, `-` prefix = descending (max 3). Sortable: fullName, email, createdAt. Default: -createdAt |
| `filter` | query | object | no | Filters as `filter[field]=value` or `filter[field][operator]=value`. Filterable: status, role, referrerId, referralStatus |
| `search` | query | string | no | Case-insensitive free-text search over the resource's search columns |

**Response 200 OK** (`application/json`) — Paginated admin user list

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data` | object[] | yes |  |
| `data[].ban` | object \| null | yes | The platform ban on the account (null = not banned) |
| `data[].ban.bannedAt` | integer | yes |  |
| `data[].ban.bannedBy` | object \| null | yes |  |
| `data[].ban.bannedBy.fullName` | string | yes |  |
| `data[].ban.bannedBy.id` | string (uuid) | yes |  |
| `data[].ban.reason` | string | yes |  |
| `data[].createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data[].deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data[].directPermissionIds` | string[] | yes | Permission IDs granted directly to this user (not via roles) |
| `data[].email` | string | yes |  |
| `data[].failedLoginAttempts` | integer | yes | Number of consecutive failed login attempts |
| `data[].fullName` | string | yes |  |
| `data[].hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data[].id` | string | yes |  |
| `data[].isActive` | boolean | yes |  |
| `data[].isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data[].isEmailVerified` | boolean | yes |  |
| `data[].isSuperAdmin` | boolean | yes |  |
| `data[].lockedUntil` | integer \| null | yes | Epoch ms when the account lockout expires (null = not locked) |
| `data[].permissions` | object[] | yes |  |
| `data[].permissions[].action` | string | yes |  |
| `data[].permissions[].description` | string \| null | yes |  |
| `data[].permissions[].group` | string \| null | yes |  |
| `data[].permissions[].id` | string | yes |  |
| `data[].permissions[].resource` | string | yes |  |
| `data[].roles` | object[] | yes |  |
| `data[].roles[].description` | string \| null | yes |  |
| `data[].roles[].id` | string | yes |  |
| `data[].roles[].name` | string | yes |  |
| `data[].signupReferralStatus` | "not_redeemed" \| "redeemed" \| null | yes | Whether the user's signup referral has been redeemed at checkout |
| `data[].signupReferrer` | object \| null | yes | Who referred this user at signup, if anyone |
| `data[].signupReferrer.fullName` | string | yes |  |
| `data[].signupReferrer.id` | string (uuid) | yes |  |
| `data[].tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data[].twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data[].updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `meta.hasNext` | boolean | yes | Whether a next page exists |
| `meta.hasPrevious` | boolean | yes | Whether a previous page exists |
| `meta.limit` | integer | yes | Items per page; range 1–100 |
| `meta.nextCursor` | string \| null | yes | Opaque cursor for the next page, or null when there are no more rows |
| `meta.page` | integer | yes | Current page (1-indexed); min 1 |
| `meta.total` | integer | yes | Total rows matching the current filters |
| `meta.totalIsCapped` | boolean | no | True when `total` is a lower bound: counting stopped at the list's cap, so there are at least this many rows (page through with `nextCursor`). Absent or false: `total` is exact. |
| `meta.totalPages` | integer | yes | Total pages for the current filters and page size; min 1 |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 403 | — | SuperAdmin privileges required |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
GET /api/v1/auth/admin/users?limit=5&search=example.com
X-Client-Type: admin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": [
    {
      "createdAt": 1791698375855,
      "updatedAt": 1793190818498,
      "isDeleted": false,
      "deletedAt": null,
      "id": "01a1827f-4349-7590-87b8-c3e133ba57a5",
      "email": "admin@example.com",
      "fullName": "Admin User",
      "isActive": true,
      "isSuperAdmin": false,
      "isEmailVerified": true,
      "twoFactorEnabled": false,
      "hasAdminAccess": true,
      "tokenVersion": 0,
      "roles": [
        {
          "id": "01a1827f-3e06-7438-92b4-3fbb54409b4f",
          "name": "Admin",
          "description": "Admin panel — manage users, settings, and platform data"
        }
      ],
      "permissions": [],
      "failedLoginAttempts": 0,
      "lockedUntil": null,
      "directPermissionIds": [],
      "signupReferrer": {
        "id": "01a1827f-436a-744d-8c9a-718e8b55cbe0",
        "fullName": "Alice Johnson"
      },
      "signupReferralStatus": "redeemed",
      "ban": null
    },
    {
      "createdAt": 1791508835855,
      "updatedAt": 1793190840647,
      "isDeleted": false,
      "deletedAt": null,
      "id": "01a1827f-433b-7236-8894-c37cafdb5f34",
      "email": "superadmin@example.com",
      "fullName": "Super Admin",
      "isActive": true,
      "isSuperAdmin": true,
      "isEmailVerified": true,
      "twoFactorEnabled": false,
      "hasAdminAccess": true,
      "tokenVersion": 0,
      "roles": [
        {
          "id": "01a1827f-3e02-717f-ac24-73bb188aaf71",
          "name": "SuperAdmin",
          "description": "Full system access (platform operator)"
        }
      ],
      "permissions": [],
      "failedLoginAttempts": 0,
      "lockedUntil": null,
      "directPermissionIds": [],
      "signupReferrer": null,
      "signupReferralStatus": null,
      "ban": null
    }
  ],
  "meta": {
    "limit": 5,
    "total": 36,
    "page": 1,
    "totalPages": 8,
    "nextCursor": "eyJhdCI6MTc4OTk4ODUyMDAwMCwiaWQiOiIwMWExODI3Zi00NGU3LTczMGQtOTMzNC1kOGYwMDNmMWE4OTUifQ",
    "hasNext": true,
    "hasPrevious": false,
    "correlationId": "XnZkqhytb2ZhZpI-cBQvf",
    "timestamp": 1793190840732
  }
}
```

### GET /api/v1/auth/admin/users/{userId}

SuperAdmin: get detailed user info including security state

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **SuperAdmin only.**
- **Permission** `READ:USER`.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_getAdminUserDetail` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `userId` | path | string (uuid) | yes |  |

**Response 200 OK** (`application/json`) — Full user detail with lockout status

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.ban` | object \| null | yes | The platform ban on the account (null = not banned) |
| `data.ban.bannedAt` | integer | yes |  |
| `data.ban.bannedBy` | object \| null | yes |  |
| `data.ban.bannedBy.fullName` | string | yes |  |
| `data.ban.bannedBy.id` | string (uuid) | yes |  |
| `data.ban.reason` | string | yes |  |
| `data.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.directPermissionIds` | string[] | yes | Permission IDs granted directly to this user (not via roles) |
| `data.email` | string | yes |  |
| `data.failedLoginAttempts` | integer | yes | Number of consecutive failed login attempts |
| `data.fullName` | string | yes |  |
| `data.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.id` | string | yes |  |
| `data.isActive` | boolean | yes |  |
| `data.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.isEmailVerified` | boolean | yes |  |
| `data.isSuperAdmin` | boolean | yes |  |
| `data.lockedUntil` | integer \| null | yes | Epoch ms when the account lockout expires (null = not locked) |
| `data.permissions` | object[] | yes |  |
| `data.permissions[].action` | string | yes |  |
| `data.permissions[].description` | string \| null | yes |  |
| `data.permissions[].group` | string \| null | yes |  |
| `data.permissions[].id` | string | yes |  |
| `data.permissions[].resource` | string | yes |  |
| `data.roles` | object[] | yes |  |
| `data.roles[].description` | string \| null | yes |  |
| `data.roles[].id` | string | yes |  |
| `data.roles[].name` | string | yes |  |
| `data.signupReferralStatus` | "not_redeemed" \| "redeemed" \| null | yes | Whether the user's signup referral has been redeemed at checkout |
| `data.signupReferrer` | object \| null | yes | Who referred this user at signup, if anyone |
| `data.signupReferrer.fullName` | string | yes |  |
| `data.signupReferrer.id` | string (uuid) | yes |  |
| `data.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 404 | — | User not found |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
GET /api/v1/auth/admin/users/01a1827f-437e-710f-a01b-556132638fc6
X-Client-Type: admin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "createdAt": 1768028160000,
    "updatedAt": 1793190833804,
    "isDeleted": false,
    "deletedAt": null,
    "id": "01a1827f-437e-710f-a01b-556132638fc6",
    "email": "grace.wilson@example.com",
    "fullName": "Grace Wilson",
    "isActive": true,
    "isSuperAdmin": false,
    "isEmailVerified": false,
    "twoFactorEnabled": false,
    "hasAdminAccess": false,
    "tokenVersion": 0,
    "roles": [
      {
        "id": "01a1827f-3e0a-715a-a7b4-c46bb0b36e4d",
        "name": "User",
        "description": "Customer app — own profile and own analytics (no admin panel)"
      }
    ],
    "permissions": [
      {
        "id": "01a1827f-3dca-7779-86bc-ce5828653d9e",
        "action": "READ",
        "resource": "GITHUB",
        "description": "View contributions of the configured GitHub repositories",
        "group": "GitHub"
      },
      {
        "id": "01a1827f-3dca-7779-86bd-43a74d71f10a",
        "action": "READ",
        "resource": "PROFILE",
        "description": "View own profile",
        "group": "Own Records"
      }
    ],
    "failedLoginAttempts": 5,
    "lockedUntil": 1793191724533,
    "directPermissionIds": [],
    "signupReferrer": null,
    "signupReferralStatus": null,
    "ban": null
  },
  "meta": {
    "correlationId": "dko-HTuebU-YP26F_7cYL",
    "timestamp": 1793190840861
  }
}
```

### POST /api/v1/auth/admin/users/{userId}/ban

SuperAdmin: ban an account — it can no longer sign in, and every session it has is revoked

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **SuperAdmin only.**
- **Permission** `DELETE:USER`.
- **Policy** `DELETE:USER` — A platform admin bans an account.
- Requires a **verified email address**.
- Rate limit: 10 requests per 60 s per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_banUser` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `userId` | path | string (uuid) | yes |  |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `reason` | string | yes | Why the account is banned (shown to platform admins only); length 1–500 |

**Response 201 Created** (`application/json`) — Account banned

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.ban` | object \| null | yes |  |
| `data.ban.bannedAt` | integer | yes |  |
| `data.ban.bannedBy` | object \| null | yes |  |
| `data.ban.bannedBy.fullName` | string | yes |  |
| `data.ban.bannedBy.id` | string (uuid) | yes |  |
| `data.ban.reason` | string | yes |  |
| `data.userId` | string (uuid) | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 403 | — | USER_BAN_SELF or USER_BAN_SUPERADMIN |
| 404 | — | User not found |
| 409 | — | USER_ALREADY_BANNED |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/admin/users/{userId}/unban

SuperAdmin: lift an account's ban — it may sign in again

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **SuperAdmin only.**
- **Permission** `DELETE:USER`.
- **Policy** `DELETE:USER` — A platform admin lifts an account's ban.
- Requires a **verified email address**.
- Rate limit: 10 requests per 60 s per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_unbanUser` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `userId` | path | string (uuid) | yes |  |

**Response 201 Created** (`application/json`) — Ban lifted

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.ban` | object \| null | yes |  |
| `data.ban.bannedAt` | integer | yes |  |
| `data.ban.bannedBy` | object \| null | yes |  |
| `data.ban.bannedBy.fullName` | string | yes |  |
| `data.ban.bannedBy.id` | string (uuid) | yes |  |
| `data.ban.reason` | string | yes |  |
| `data.userId` | string (uuid) | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 404 | — | User not found |
| 409 | — | USER_NOT_BANNED |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### PATCH /api/v1/auth/admin/users/{userId}/unlock

SuperAdmin: unlock a locked user account

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **SuperAdmin only.**
- **Permission** `UPDATE:USER`.
- **Policy** `UPDATE:USER` — SuperAdmin can unlock any user account.
- Requires a **verified email address**.
- Rate limit: `THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_unlockUser` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `userId` | path | string (uuid) | yes |  |

**Response 200 OK** (`application/json`) — Account unlocked

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes | Human-readable status message |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 404 | — | User not found |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
PATCH /api/v1/auth/admin/users/01a1827f-437e-710f-a01b-556132638fc6/unlock
X-Client-Type: admin
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "User account has been unlocked successfully."
  },
  "meta": {
    "correlationId": "6NwgM2dY-K8RqX_rKSF_9",
    "timestamp": 1793190840884
  }
}
```

### POST /api/v1/auth/change-password

Change password for the authenticated user

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — User can only change their own password.
- Rate limit: 3 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_changePassword` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `confirmPassword` | string | yes | at least 1 characters |
| `currentPassword` | string | yes | at least 1 characters |
| `newPassword` | string | yes | at least 8 characters |

**Response 200 OK** (`application/json`) — Password changed successfully

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as brew.cashier@kl-rewards.demo (merchant portal).

```http
POST /api/v1/auth/change-password
X-Client-Type: merchant
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{
  "currentPassword": "BrewCashier@123",
  "newPassword": "BrewCashier@2026",
  "confirmPassword": "BrewCashier@2026"
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "Password changed successfully"
  },
  "meta": {
    "correlationId": "6YLjVF3aSKeVczRYbFyUu",
    "timestamp": 1793190843260
  }
}
```

### POST /api/v1/auth/forgot-password

Request a password reset email

- **Public** — no session required.
- Rate limit: 3 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_forgotPassword` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `client_type` | query | "web" \| "admin" \| "merchant" \| "mobile" | no | Which frontend initiated the action (fallback for the X-Client-Type header). |
| `x-client-type` | header | string | no | Set to 'admin' or 'merchant' so the reset link targets the correct frontend. Defaults to the web app. |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `email` | string (email) | yes | The email address associated with the user account; at most 100 characters |

**Response 200 OK** (`application/json`) — Password reset email sent (if account exists)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as no session.

```http
POST /api/v1/auth/forgot-password
X-Client-Type: web
X-Mutation-Intent: same-origin
Content-Type: application/json

{
  "email": "isla.taylor@example.com"
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "If an account with that email exists, a password reset link has been sent."
  },
  "meta": {
    "correlationId": "zUFR-bG9zMEdj99_3KxFt",
    "timestamp": 1793190841253
  }
}
```

### POST /api/v1/auth/login

Authenticate with email and password

- **Public** — no session required.
- Rate limit: 5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_login` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `client_type` | query | "web" \| "admin" \| "merchant" \| "mobile" | no | Which frontend initiated the action (fallback for the X-Client-Type header). |
| `x-client-type` | header | string | no | Set to 'admin' when logging in from the admin panel (only users with isSuperAdmin === true or the ADMIN_DASHBOARD permission may use this), 'merchant' from the merchant portal, or 'mobile' from the mobile app (tokens in the body, no cookies; requires X-App-Version). |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `email` | string (email) | yes | User email address; at most 100 characters |
| `password` | string | yes | User password; at least 1 characters |

**Response 201 Created** (`application/json`) — Login result — browser client types: tokens set as httpOnly cookies, never in the body; client type mobile: tokens returned in the body with tokenTransport: body

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.⟨shape 1⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 1⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 1⟩ message` | string | yes |  |
| `data.⟨shape 1⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 1⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 1⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 1⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 1⟩ user` | object | no |  |
| `data.⟨shape 1⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 1⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 1⟩ user.email` | string | yes |  |
| `data.⟨shape 1⟩ user.fullName` | string | yes |  |
| `data.⟨shape 1⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 1⟩ user.id` | string | yes |  |
| `data.⟨shape 1⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 1⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 1⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 1⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 1⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 1⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 1⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 1⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 1⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 2⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 2⟩ message` | string | yes |  |
| `data.⟨shape 2⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 2⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 2⟩ user` | object | no |  |
| `data.⟨shape 2⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 2⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 2⟩ user.email` | string | yes |  |
| `data.⟨shape 2⟩ user.fullName` | string | yes |  |
| `data.⟨shape 2⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 2⟩ user.id` | string | yes |  |
| `data.⟨shape 2⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 2⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 2⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 2⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 2⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 2⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 2⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 2⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 2⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 3⟩ message` | string | yes |  |
| `data.⟨shape 3⟩ passkeyAvailable` | boolean | yes |  |
| `data.⟨shape 3⟩ requiresTwoFactor` | true | yes |  |
| `data.⟨shape 3⟩ tempToken` | string | yes | at least 1 characters |
| `data.⟨shape 4⟩ message` | string | yes |  |
| `data.⟨shape 4⟩ requiresVerification` | true | yes |  |
| `data.⟨shape 4⟩ verificationId` | string | yes | at least 1 characters |
| `data.⟨shape 5⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 5⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 5⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 5⟩ user` | object | yes |  |
| `data.⟨shape 5⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 5⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 5⟩ user.email` | string | yes |  |
| `data.⟨shape 5⟩ user.fullName` | string | yes |  |
| `data.⟨shape 5⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 5⟩ user.id` | string | yes |  |
| `data.⟨shape 5⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 5⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 5⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 5⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 5⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 5⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 5⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 5⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 5⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 6⟩ user` | object | yes |  |
| `data.⟨shape 6⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 6⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 6⟩ user.email` | string | yes |  |
| `data.⟨shape 6⟩ user.fullName` | string | yes |  |
| `data.⟨shape 6⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 6⟩ user.id` | string | yes |  |
| `data.⟨shape 6⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 6⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 6⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 6⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 6⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 6⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 6⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 6⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 6⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | — | Invalid credentials / Account locked |
| 403 | — | Admin access required (when X-Client-Type: admin and user is not superadmin) |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
POST /api/v1/auth/login
X-Client-Type: admin
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{
  "email": "superadmin@example.com",
  "password": "SuperAdmin@123"
}
```

Response `201 Created` (application/json):

```json
{
  "success": true,
  "data": {
    "user": {
      "createdAt": 1791508835855,
      "updatedAt": 1793190818486,
      "isDeleted": false,
      "deletedAt": null,
      "id": "01a1827f-433b-7236-8894-c37cafdb5f34",
      "email": "superadmin@example.com",
      "fullName": "Super Admin",
      "isActive": true,
      "isSuperAdmin": true,
      "isEmailVerified": true,
      "twoFactorEnabled": false,
      "hasAdminAccess": true,
      "tokenVersion": 0,
      "roles": [
        {
          "id": "01a1827f-3e02-717f-ac24-73bb188aaf71",
          "name": "SuperAdmin",
          "description": "Full system access (platform operator)"
        }
      ]
    }
  },
  "meta": {
    "correlationId": "Ql9yBGqfOPctUrFZxLnfN",
    "timestamp": 1793190839908
  }
}
```

### POST /api/v1/auth/login/2fa

Complete login with a TOTP code

- **Public** — no session required.
- Rate limit: 10 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `TwoFactorController_loginWithTwoFactor` · [source](../../../apps/api/src/contexts/identity/presentation/http/two-factor.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `tempToken` | string | yes | at least 1 characters |
| `token` | string | yes | exactly 6 characters; pattern `^\d{6}$` |

**Response 200 OK** (`application/json`) — Login result — browser client types: tokens set as httpOnly cookies, never in the body; client type mobile: tokens returned in the body with tokenTransport: body

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.⟨shape 1⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 1⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 1⟩ message` | string | yes |  |
| `data.⟨shape 1⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 1⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 1⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 1⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 1⟩ user` | object | no |  |
| `data.⟨shape 1⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 1⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 1⟩ user.email` | string | yes |  |
| `data.⟨shape 1⟩ user.fullName` | string | yes |  |
| `data.⟨shape 1⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 1⟩ user.id` | string | yes |  |
| `data.⟨shape 1⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 1⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 1⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 1⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 1⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 1⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 1⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 1⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 1⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 2⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 2⟩ message` | string | yes |  |
| `data.⟨shape 2⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 2⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 2⟩ user` | object | no |  |
| `data.⟨shape 2⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 2⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 2⟩ user.email` | string | yes |  |
| `data.⟨shape 2⟩ user.fullName` | string | yes |  |
| `data.⟨shape 2⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 2⟩ user.id` | string | yes |  |
| `data.⟨shape 2⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 2⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 2⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 2⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 2⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 2⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 2⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 2⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 2⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 3⟩ message` | string | yes |  |
| `data.⟨shape 3⟩ passkeyAvailable` | boolean | yes |  |
| `data.⟨shape 3⟩ requiresTwoFactor` | true | yes |  |
| `data.⟨shape 3⟩ tempToken` | string | yes | at least 1 characters |
| `data.⟨shape 4⟩ message` | string | yes |  |
| `data.⟨shape 4⟩ requiresVerification` | true | yes |  |
| `data.⟨shape 4⟩ verificationId` | string | yes | at least 1 characters |
| `data.⟨shape 5⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 5⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 5⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 5⟩ user` | object | yes |  |
| `data.⟨shape 5⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 5⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 5⟩ user.email` | string | yes |  |
| `data.⟨shape 5⟩ user.fullName` | string | yes |  |
| `data.⟨shape 5⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 5⟩ user.id` | string | yes |  |
| `data.⟨shape 5⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 5⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 5⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 5⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 5⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 5⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 5⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 5⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 5⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 6⟩ user` | object | yes |  |
| `data.⟨shape 6⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 6⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 6⟩ user.email` | string | yes |  |
| `data.⟨shape 6⟩ user.fullName` | string | yes |  |
| `data.⟨shape 6⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 6⟩ user.id` | string | yes |  |
| `data.⟨shape 6⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 6⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 6⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 6⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 6⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 6⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 6⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 6⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 6⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as david.lee@example.com (web app).

```http
POST /api/v1/auth/login/2fa
X-Client-Type: web
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{
  "tempToken": "<redacted: one-time secret>",
  "token": "<redacted: one-time secret>"
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "requiresEnrollment": true,
    "enrollmentReason": "email_verification",
    "message": "Verify your email address to continue.",
    "user": {
      "createdAt": 1764586020000,
      "updatedAt": 1793190844047,
      "isDeleted": false,
      "deletedAt": null,
      "id": "01a1827f-4374-73a5-b4b6-d9512a2b663a",
      "email": "david.lee@example.com",
      "fullName": "David Lee",
      "isActive": true,
      "isSuperAdmin": false,
      "isEmailVerified": false,
      "twoFactorEnabled": true,
      "hasAdminAccess": true,
      "tokenVersion": 4,
      "roles": [
        {
          "id": "01a1827f-3e06-7438-92b4-3fbb54409b4f",
          "name": "Admin",
          "description": "Admin panel — manage users, settings, and platform data"
        },
        {
          "id": "019b76da-a800-7856-a233-c666b02b0dc9",
          "name": "Support Agent",
          "description": "Support desk — Support Viewer plus correcting customer account details"
        }
      ]
    }
  },
  "meta": {
    "correlationId": "Zu6sMAI70Hgxpyq5XsKlY",
    "timestamp": 1793190844124
  }
}
```

### POST /api/v1/auth/login/2fa/passkey

Complete a password sign-in with a passkey instead of a TOTP or backup code

- **Public** — no session required.
- Rate limit: 10 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `PasskeysController_completeSecondFactor` · [source](../../../apps/api/src/contexts/identity/presentation/http/passkeys.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `challengeId` | string (uuid) | yes |  |
| `response` | object | yes |  |
| `response.authenticatorAttachment` | "platform" \| "cross-platform" | no |  |
| `response.clientExtensionResults` | object | yes |  |
| `response.clientExtensionResults.credProps` | object | no |  |
| `response.clientExtensionResults.credProps.rk` | boolean | no |  |
| `response.id` | string | yes | length 1–1364; pattern `^[A-Za-z0-9_-]+$` |
| `response.rawId` | string | yes | length 1–1364; pattern `^[A-Za-z0-9_-]+$` |
| `response.response` | object | yes |  |
| `response.response.authenticatorData` | string | yes | length 1–16384; pattern `^[A-Za-z0-9_-]+$` |
| `response.response.clientDataJSON` | string | yes | length 1–16384; pattern `^[A-Za-z0-9_-]+$` |
| `response.response.signature` | string | yes | length 1–16384; pattern `^[A-Za-z0-9_-]+$` |
| `response.response.userHandle` | string | no | length 1–86; pattern `^[A-Za-z0-9_-]+$` |
| `response.type` | "public-key" | yes |  |
| `tempToken` | string | yes | at least 1 characters |

**Response 200 OK** (`application/json`) — Login result — browser client types: tokens set as httpOnly cookies, never in the body; client type mobile: tokens returned in the body with tokenTransport: body

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.⟨shape 1⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 1⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 1⟩ message` | string | yes |  |
| `data.⟨shape 1⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 1⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 1⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 1⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 1⟩ user` | object | no |  |
| `data.⟨shape 1⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 1⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 1⟩ user.email` | string | yes |  |
| `data.⟨shape 1⟩ user.fullName` | string | yes |  |
| `data.⟨shape 1⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 1⟩ user.id` | string | yes |  |
| `data.⟨shape 1⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 1⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 1⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 1⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 1⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 1⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 1⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 1⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 1⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 2⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 2⟩ message` | string | yes |  |
| `data.⟨shape 2⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 2⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 2⟩ user` | object | no |  |
| `data.⟨shape 2⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 2⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 2⟩ user.email` | string | yes |  |
| `data.⟨shape 2⟩ user.fullName` | string | yes |  |
| `data.⟨shape 2⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 2⟩ user.id` | string | yes |  |
| `data.⟨shape 2⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 2⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 2⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 2⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 2⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 2⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 2⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 2⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 2⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 3⟩ message` | string | yes |  |
| `data.⟨shape 3⟩ passkeyAvailable` | boolean | yes |  |
| `data.⟨shape 3⟩ requiresTwoFactor` | true | yes |  |
| `data.⟨shape 3⟩ tempToken` | string | yes | at least 1 characters |
| `data.⟨shape 4⟩ message` | string | yes |  |
| `data.⟨shape 4⟩ requiresVerification` | true | yes |  |
| `data.⟨shape 4⟩ verificationId` | string | yes | at least 1 characters |
| `data.⟨shape 5⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 5⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 5⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 5⟩ user` | object | yes |  |
| `data.⟨shape 5⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 5⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 5⟩ user.email` | string | yes |  |
| `data.⟨shape 5⟩ user.fullName` | string | yes |  |
| `data.⟨shape 5⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 5⟩ user.id` | string | yes |  |
| `data.⟨shape 5⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 5⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 5⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 5⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 5⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 5⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 5⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 5⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 5⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 6⟩ user` | object | yes |  |
| `data.⟨shape 6⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 6⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 6⟩ user.email` | string | yes |  |
| `data.⟨shape 6⟩ user.fullName` | string | yes |  |
| `data.⟨shape 6⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 6⟩ user.id` | string | yes |  |
| `data.⟨shape 6⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 6⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 6⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 6⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 6⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 6⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 6⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 6⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 6⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/login/2fa/passkey/options

The navigator.credentials.get() options of a passkey second factor, for the tempToken a password sign-in answered

- **Public** — no session required.
- Rate limit: 10 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `PasskeysController_startSecondFactor` · [source](../../../apps/api/src/contexts/identity/presentation/http/passkeys.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `tempToken` | string | yes | at least 1 characters |

**Response 201 Created** (`application/json`) — The request options (the account's passkeys) and the id of their challenge

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.challengeId` | string (uuid) | yes |  |
| `data.options` | object | yes |  |
| `data.options.allowCredentials` | object[] | no | 0–20 items |
| `data.options.allowCredentials[].id` | string | yes | length 1–1364; pattern `^[A-Za-z0-9_-]+$` |
| `data.options.allowCredentials[].transports` | "ble" \| "cable" \| "hybrid" \| "internal" \| "nfc" \| "smart-card" \| "usb"[] | no | 0–16 items |
| `data.options.allowCredentials[].type` | "public-key" | yes |  |
| `data.options.challenge` | string | yes | length 1–128; pattern `^[A-Za-z0-9_-]+$` |
| `data.options.extensions` | object | no |  |
| `data.options.extensions.credProps` | boolean | no |  |
| `data.options.hints` | "hybrid" \| "security-key" \| "client-device"[] | no |  |
| `data.options.rpId` | string | no | length 1–253 |
| `data.options.timeout` | integer | no |  |
| `data.options.userVerification` | "required" \| "preferred" \| "discouraged" | no |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/login/backup-code

Complete login with a one-time backup code

- **Public** — no session required.
- Rate limit: 10 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `TwoFactorController_loginWithBackupCode` · [source](../../../apps/api/src/contexts/identity/presentation/http/two-factor.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `backupCode` | string | yes | exactly 16 characters; pattern `^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{16}$` |
| `tempToken` | string | yes | at least 1 characters |

**Response 200 OK** (`application/json`) — Login result — browser client types: tokens set as httpOnly cookies, never in the body; client type mobile: tokens returned in the body with tokenTransport: body

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.⟨shape 1⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 1⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 1⟩ message` | string | yes |  |
| `data.⟨shape 1⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 1⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 1⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 1⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 1⟩ user` | object | no |  |
| `data.⟨shape 1⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 1⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 1⟩ user.email` | string | yes |  |
| `data.⟨shape 1⟩ user.fullName` | string | yes |  |
| `data.⟨shape 1⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 1⟩ user.id` | string | yes |  |
| `data.⟨shape 1⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 1⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 1⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 1⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 1⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 1⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 1⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 1⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 1⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 2⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 2⟩ message` | string | yes |  |
| `data.⟨shape 2⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 2⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 2⟩ user` | object | no |  |
| `data.⟨shape 2⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 2⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 2⟩ user.email` | string | yes |  |
| `data.⟨shape 2⟩ user.fullName` | string | yes |  |
| `data.⟨shape 2⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 2⟩ user.id` | string | yes |  |
| `data.⟨shape 2⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 2⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 2⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 2⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 2⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 2⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 2⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 2⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 2⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 3⟩ message` | string | yes |  |
| `data.⟨shape 3⟩ passkeyAvailable` | boolean | yes |  |
| `data.⟨shape 3⟩ requiresTwoFactor` | true | yes |  |
| `data.⟨shape 3⟩ tempToken` | string | yes | at least 1 characters |
| `data.⟨shape 4⟩ message` | string | yes |  |
| `data.⟨shape 4⟩ requiresVerification` | true | yes |  |
| `data.⟨shape 4⟩ verificationId` | string | yes | at least 1 characters |
| `data.⟨shape 5⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 5⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 5⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 5⟩ user` | object | yes |  |
| `data.⟨shape 5⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 5⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 5⟩ user.email` | string | yes |  |
| `data.⟨shape 5⟩ user.fullName` | string | yes |  |
| `data.⟨shape 5⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 5⟩ user.id` | string | yes |  |
| `data.⟨shape 5⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 5⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 5⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 5⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 5⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 5⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 5⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 5⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 5⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 6⟩ user` | object | yes |  |
| `data.⟨shape 6⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 6⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 6⟩ user.email` | string | yes |  |
| `data.⟨shape 6⟩ user.fullName` | string | yes |  |
| `data.⟨shape 6⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 6⟩ user.id` | string | yes |  |
| `data.⟨shape 6⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 6⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 6⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 6⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 6⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 6⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 6⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 6⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 6⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as david.lee@example.com (web app).

```http
POST /api/v1/auth/login/backup-code
X-Client-Type: web
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{
  "tempToken": "<redacted: one-time secret>",
  "backupCode": "EG3742E3E9U6BFPQ"
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "requiresEnrollment": true,
    "enrollmentReason": "email_verification",
    "message": "Verify your email address to continue.",
    "user": {
      "createdAt": 1764586020000,
      "updatedAt": 1793190844566,
      "isDeleted": false,
      "deletedAt": null,
      "id": "01a1827f-4374-73a5-b4b6-d9512a2b663a",
      "email": "david.lee@example.com",
      "fullName": "David Lee",
      "isActive": true,
      "isSuperAdmin": false,
      "isEmailVerified": false,
      "twoFactorEnabled": true,
      "hasAdminAccess": true,
      "tokenVersion": 4,
      "roles": [
        {
          "id": "01a1827f-3e06-7438-92b4-3fbb54409b4f",
          "name": "Admin",
          "description": "Admin panel — manage users, settings, and platform data"
        },
        {
          "id": "019b76da-a800-7856-a233-c666b02b0dc9",
          "name": "Support Agent",
          "description": "Support desk — Support Viewer plus correcting customer account details"
        }
      ]
    }
  },
  "meta": {
    "correlationId": "6-bQdREUZ0MBxuvskzdCq",
    "timestamp": 1793190844937
  }
}
```

### POST /api/v1/auth/login/passkey

Sign in with a passkey alone (possession plus user verification: a multi-factor sign-in)

- **Public** — no session required.
- Rate limit: 10 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `PasskeysController_completePasswordless` · [source](../../../apps/api/src/contexts/identity/presentation/http/passkeys.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `client_type` | query | "web" \| "admin" \| "merchant" \| "mobile" | no | Which frontend initiated the action (fallback for the X-Client-Type header). |
| `x-client-type` | header | string | no | The app signing in, exactly as for POST /auth/login (admin and merchant apply their sign-in gates). |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `challengeId` | string (uuid) | yes |  |
| `response` | object | yes |  |
| `response.authenticatorAttachment` | "platform" \| "cross-platform" | no |  |
| `response.clientExtensionResults` | object | yes |  |
| `response.clientExtensionResults.credProps` | object | no |  |
| `response.clientExtensionResults.credProps.rk` | boolean | no |  |
| `response.id` | string | yes | length 1–1364; pattern `^[A-Za-z0-9_-]+$` |
| `response.rawId` | string | yes | length 1–1364; pattern `^[A-Za-z0-9_-]+$` |
| `response.response` | object | yes |  |
| `response.response.authenticatorData` | string | yes | length 1–16384; pattern `^[A-Za-z0-9_-]+$` |
| `response.response.clientDataJSON` | string | yes | length 1–16384; pattern `^[A-Za-z0-9_-]+$` |
| `response.response.signature` | string | yes | length 1–16384; pattern `^[A-Za-z0-9_-]+$` |
| `response.response.userHandle` | string | no | length 1–86; pattern `^[A-Za-z0-9_-]+$` |
| `response.type` | "public-key" | yes |  |

**Response 200 OK** (`application/json`) — Login result — browser client types: tokens set as httpOnly cookies, never in the body; client type mobile: tokens returned in the body with tokenTransport: body

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.⟨shape 1⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 1⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 1⟩ message` | string | yes |  |
| `data.⟨shape 1⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 1⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 1⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 1⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 1⟩ user` | object | no |  |
| `data.⟨shape 1⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 1⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 1⟩ user.email` | string | yes |  |
| `data.⟨shape 1⟩ user.fullName` | string | yes |  |
| `data.⟨shape 1⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 1⟩ user.id` | string | yes |  |
| `data.⟨shape 1⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 1⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 1⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 1⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 1⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 1⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 1⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 1⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 1⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 2⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 2⟩ message` | string | yes |  |
| `data.⟨shape 2⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 2⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 2⟩ user` | object | no |  |
| `data.⟨shape 2⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 2⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 2⟩ user.email` | string | yes |  |
| `data.⟨shape 2⟩ user.fullName` | string | yes |  |
| `data.⟨shape 2⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 2⟩ user.id` | string | yes |  |
| `data.⟨shape 2⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 2⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 2⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 2⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 2⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 2⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 2⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 2⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 2⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 3⟩ message` | string | yes |  |
| `data.⟨shape 3⟩ passkeyAvailable` | boolean | yes |  |
| `data.⟨shape 3⟩ requiresTwoFactor` | true | yes |  |
| `data.⟨shape 3⟩ tempToken` | string | yes | at least 1 characters |
| `data.⟨shape 4⟩ message` | string | yes |  |
| `data.⟨shape 4⟩ requiresVerification` | true | yes |  |
| `data.⟨shape 4⟩ verificationId` | string | yes | at least 1 characters |
| `data.⟨shape 5⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 5⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 5⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 5⟩ user` | object | yes |  |
| `data.⟨shape 5⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 5⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 5⟩ user.email` | string | yes |  |
| `data.⟨shape 5⟩ user.fullName` | string | yes |  |
| `data.⟨shape 5⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 5⟩ user.id` | string | yes |  |
| `data.⟨shape 5⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 5⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 5⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 5⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 5⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 5⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 5⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 5⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 5⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 6⟩ user` | object | yes |  |
| `data.⟨shape 6⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 6⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 6⟩ user.email` | string | yes |  |
| `data.⟨shape 6⟩ user.fullName` | string | yes |  |
| `data.⟨shape 6⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 6⟩ user.id` | string | yes |  |
| `data.⟨shape 6⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 6⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 6⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 6⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 6⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 6⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 6⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 6⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 6⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | — | The challenge expired or was used, or the passkey could not be verified |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/login/passkey/options

The navigator.credentials.get() options of a passwordless sign-in (no account is named)

- **Public** — no session required.
- Rate limit: 5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `PasskeysController_startPasswordless` · [source](../../../apps/api/src/contexts/identity/presentation/http/passkeys.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `client_type` | query | "web" \| "admin" \| "merchant" \| "mobile" | no | Which frontend initiated the action (fallback for the X-Client-Type header). |

**Request body** (`application/json`, required)

_No fields._

**Response 201 Created** (`application/json`) — The request options and the id of their challenge

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.challengeId` | string (uuid) | yes |  |
| `data.options` | object | yes |  |
| `data.options.allowCredentials` | object[] | no | 0–20 items |
| `data.options.allowCredentials[].id` | string | yes | length 1–1364; pattern `^[A-Za-z0-9_-]+$` |
| `data.options.allowCredentials[].transports` | "ble" \| "cable" \| "hybrid" \| "internal" \| "nfc" \| "smart-card" \| "usb"[] | no | 0–16 items |
| `data.options.allowCredentials[].type` | "public-key" | yes |  |
| `data.options.challenge` | string | yes | length 1–128; pattern `^[A-Za-z0-9_-]+$` |
| `data.options.extensions` | object | no |  |
| `data.options.extensions.credProps` | boolean | no |  |
| `data.options.hints` | "hybrid" \| "security-key" \| "client-device"[] | no |  |
| `data.options.rpId` | string | no | length 1–253 |
| `data.options.timeout` | integer | no |  |
| `data.options.userVerification` | "required" \| "preferred" \| "discouraged" | no |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/magic-link

Email a single-use sign-in link and code (the same answer whether or not the account exists)

- **Public** — no session required.
- Rate limit: 3 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `MagicLinkController_request` · [source](../../../apps/api/src/contexts/identity/presentation/http/magic-link.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `client_type` | query | "web" \| "admin" \| "merchant" \| "mobile" | no | Which frontend initiated the action (fallback for the X-Client-Type header). |
| `x-client-type` | header | string | no | The app signing in, exactly as for POST /auth/login: 'admin' or 'merchant' apply their sign-in gates and make the link open that app; 'mobile' delivers tokens in the body. |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `email` | string (email) | yes | The email address of the account; at most 100 characters |

**Response 201 Created** (`application/json`) — The link was sent if the account exists

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/magic-link/redeem

Sign in with a magic link's token

- **Public** — no session required.
- Rate limit: 5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `MagicLinkController_redeem` · [source](../../../apps/api/src/contexts/identity/presentation/http/magic-link.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `client_type` | query | "web" \| "admin" \| "merchant" \| "mobile" | no | Which frontend initiated the action (fallback for the X-Client-Type header). |
| `x-client-type` | header | string | no | The app signing in, exactly as for POST /auth/login: 'admin' or 'merchant' apply their sign-in gates and make the link open that app; 'mobile' delivers tokens in the body. |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `token` | string | yes | The token from the sign-in link (64 hex characters); exactly 64 characters; pattern `^[0-9a-f]+$` |

**Response 201 Created** (`application/json`) — Login result — browser client types: tokens set as httpOnly cookies, never in the body; client type mobile: tokens returned in the body with tokenTransport: body

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.⟨shape 1⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 1⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 1⟩ message` | string | yes |  |
| `data.⟨shape 1⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 1⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 1⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 1⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 1⟩ user` | object | no |  |
| `data.⟨shape 1⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 1⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 1⟩ user.email` | string | yes |  |
| `data.⟨shape 1⟩ user.fullName` | string | yes |  |
| `data.⟨shape 1⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 1⟩ user.id` | string | yes |  |
| `data.⟨shape 1⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 1⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 1⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 1⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 1⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 1⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 1⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 1⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 1⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 2⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 2⟩ message` | string | yes |  |
| `data.⟨shape 2⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 2⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 2⟩ user` | object | no |  |
| `data.⟨shape 2⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 2⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 2⟩ user.email` | string | yes |  |
| `data.⟨shape 2⟩ user.fullName` | string | yes |  |
| `data.⟨shape 2⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 2⟩ user.id` | string | yes |  |
| `data.⟨shape 2⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 2⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 2⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 2⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 2⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 2⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 2⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 2⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 2⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 3⟩ message` | string | yes |  |
| `data.⟨shape 3⟩ passkeyAvailable` | boolean | yes |  |
| `data.⟨shape 3⟩ requiresTwoFactor` | true | yes |  |
| `data.⟨shape 3⟩ tempToken` | string | yes | at least 1 characters |
| `data.⟨shape 4⟩ message` | string | yes |  |
| `data.⟨shape 4⟩ requiresVerification` | true | yes |  |
| `data.⟨shape 4⟩ verificationId` | string | yes | at least 1 characters |
| `data.⟨shape 5⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 5⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 5⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 5⟩ user` | object | yes |  |
| `data.⟨shape 5⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 5⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 5⟩ user.email` | string | yes |  |
| `data.⟨shape 5⟩ user.fullName` | string | yes |  |
| `data.⟨shape 5⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 5⟩ user.id` | string | yes |  |
| `data.⟨shape 5⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 5⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 5⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 5⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 5⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 5⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 5⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 5⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 5⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 6⟩ user` | object | yes |  |
| `data.⟨shape 6⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 6⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 6⟩ user.email` | string | yes |  |
| `data.⟨shape 6⟩ user.fullName` | string | yes |  |
| `data.⟨shape 6⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 6⟩ user.id` | string | yes |  |
| `data.⟨shape 6⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 6⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 6⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 6⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 6⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 6⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 6⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 6⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 6⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | — | The link is invalid, used or expired |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/magic-link/redeem-code

Sign in with a magic link's six-digit code (on another device)

- **Public** — no session required.
- Rate limit: 5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `MagicLinkController_redeemCode` · [source](../../../apps/api/src/contexts/identity/presentation/http/magic-link.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `client_type` | query | "web" \| "admin" \| "merchant" \| "mobile" | no | Which frontend initiated the action (fallback for the X-Client-Type header). |
| `x-client-type` | header | string | no | The app signing in, exactly as for POST /auth/login: 'admin' or 'merchant' apply their sign-in gates and make the link open that app; 'mobile' delivers tokens in the body. |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `code` | string | yes | The six-digit code from the email |
| `email` | string (email) | yes | The email address the link was sent to; at most 100 characters |

**Response 201 Created** (`application/json`) — Login result — browser client types: tokens set as httpOnly cookies, never in the body; client type mobile: tokens returned in the body with tokenTransport: body

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.⟨shape 1⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 1⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 1⟩ message` | string | yes |  |
| `data.⟨shape 1⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 1⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 1⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 1⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 1⟩ user` | object | no |  |
| `data.⟨shape 1⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 1⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 1⟩ user.email` | string | yes |  |
| `data.⟨shape 1⟩ user.fullName` | string | yes |  |
| `data.⟨shape 1⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 1⟩ user.id` | string | yes |  |
| `data.⟨shape 1⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 1⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 1⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 1⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 1⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 1⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 1⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 1⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 1⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 2⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 2⟩ message` | string | yes |  |
| `data.⟨shape 2⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 2⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 2⟩ user` | object | no |  |
| `data.⟨shape 2⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 2⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 2⟩ user.email` | string | yes |  |
| `data.⟨shape 2⟩ user.fullName` | string | yes |  |
| `data.⟨shape 2⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 2⟩ user.id` | string | yes |  |
| `data.⟨shape 2⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 2⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 2⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 2⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 2⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 2⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 2⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 2⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 2⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 3⟩ message` | string | yes |  |
| `data.⟨shape 3⟩ passkeyAvailable` | boolean | yes |  |
| `data.⟨shape 3⟩ requiresTwoFactor` | true | yes |  |
| `data.⟨shape 3⟩ tempToken` | string | yes | at least 1 characters |
| `data.⟨shape 4⟩ message` | string | yes |  |
| `data.⟨shape 4⟩ requiresVerification` | true | yes |  |
| `data.⟨shape 4⟩ verificationId` | string | yes | at least 1 characters |
| `data.⟨shape 5⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 5⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 5⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 5⟩ user` | object | yes |  |
| `data.⟨shape 5⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 5⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 5⟩ user.email` | string | yes |  |
| `data.⟨shape 5⟩ user.fullName` | string | yes |  |
| `data.⟨shape 5⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 5⟩ user.id` | string | yes |  |
| `data.⟨shape 5⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 5⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 5⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 5⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 5⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 5⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 5⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 5⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 5⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 6⟩ user` | object | yes |  |
| `data.⟨shape 6⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 6⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 6⟩ user.email` | string | yes |  |
| `data.⟨shape 6⟩ user.fullName` | string | yes |  |
| `data.⟨shape 6⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 6⟩ user.id` | string | yes |  |
| `data.⟨shape 6⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 6⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 6⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 6⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 6⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 6⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 6⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 6⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 6⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | — | The code is wrong, or the link is used, expired or spent by wrong codes |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### GET /api/v1/auth/me

Get the currently authenticated user's profile

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_getMe` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Response 200 OK** (`application/json`) — Current user profile

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.email` | string | yes |  |
| `data.fullName` | string | yes |  |
| `data.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.id` | string | yes |  |
| `data.isActive` | boolean | yes |  |
| `data.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.isEmailVerified` | boolean | yes |  |
| `data.isSuperAdmin` | boolean | yes |  |
| `data.roles` | object[] | yes |  |
| `data.roles[].description` | string \| null | yes |  |
| `data.roles[].id` | string | yes |  |
| `data.roles[].name` | string | yes |  |
| `data.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | — | Access token missing / invalid |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
GET /api/v1/auth/me
X-Client-Type: admin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "createdAt": 1791508835855,
    "updatedAt": 1793190818486,
    "isDeleted": false,
    "deletedAt": null,
    "id": "01a1827f-433b-7236-8894-c37cafdb5f34",
    "email": "superadmin@example.com",
    "fullName": "Super Admin",
    "isActive": true,
    "isSuperAdmin": true,
    "isEmailVerified": true,
    "twoFactorEnabled": false,
    "hasAdminAccess": true,
    "tokenVersion": 0,
    "roles": [
      {
        "id": "01a1827f-3e02-717f-ac24-73bb188aaf71",
        "name": "SuperAdmin",
        "description": "Full system access (platform operator)"
      }
    ]
  },
  "meta": {
    "correlationId": "cYt7hMHfqnkQQdYi8twsI",
    "timestamp": 1793190840370
  }
}
```

### POST /api/v1/auth/mfa/recovery

Initiate an admin-reviewed MFA recovery request

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — User can initiate MFA recovery for their own account.
- Rate limit: 3 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `MfaRecoveryController_initiateRecovery` · [source](../../../apps/api/src/contexts/identity/presentation/http/mfa-recovery.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `reason` | string | no |  |

**Response 200 OK** (`application/json`) — Recovery request status

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |
| `data.scheduledUnlockAt` | integer | no |  |
| `data.status` | "PENDING" \| "APPROVED" \| "DENIED" \| "COMPLETED" \| "NONE" | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as david.lee@example.com (web app).

```http
POST /api/v1/auth/mfa/recovery
X-Client-Type: web
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{
  "reason": "Lost my phone"
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "status": "PENDING",
    "message": "MFA recovery request submitted. An administrator will review it shortly."
  },
  "meta": {
    "correlationId": "xt9pTO3v2DvdnMHXEluQD",
    "timestamp": 1793190872119
  }
}
```

### GET /api/v1/auth/mfa/recovery/status

Get the current MFA recovery request status

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `MfaRecoveryController_getRecoveryStatus` · [source](../../../apps/api/src/contexts/identity/presentation/http/mfa-recovery.controller.ts)

**Response 200 OK** (`application/json`) — Recovery request status

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |
| `data.scheduledUnlockAt` | integer | no |  |
| `data.status` | "PENDING" \| "APPROVED" \| "DENIED" \| "COMPLETED" \| "NONE" | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as david.lee@example.com (web app).

```http
GET /api/v1/auth/mfa/recovery/status
X-Client-Type: web
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "status": "PENDING",
    "message": "Your MFA recovery request is pending administrator review."
  },
  "meta": {
    "correlationId": "prXP8Mo44Yy8Of1nFF_Ff",
    "timestamp": 1793190872150
  }
}
```

### GET /api/v1/auth/passkeys

List the caller's passkeys, newest first (names, sync state and last use — never a key)

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `READ:USER (own record only)` — A user lists their own passkeys.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `PasskeysController_listPasskeys` · [source](../../../apps/api/src/contexts/identity/presentation/http/passkeys.controller.ts)

**Response 200 OK** (`application/json`) — The caller's live passkeys

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.passkeys` | object[] | yes | 0–20 items |
| `data.passkeys[].backedUp` | boolean | yes |  |
| `data.passkeys[].createdAt` | integer | yes |  |
| `data.passkeys[].deviceType` | "SINGLE_DEVICE" \| "MULTI_DEVICE" | yes |  |
| `data.passkeys[].id` | string (uuid) | yes |  |
| `data.passkeys[].lastUsedAt` | integer \| null | yes |  |
| `data.passkeys[].name` | string | yes | length 1–64 |
| `data.passkeys[].transports` | "ble" \| "cable" \| "hybrid" \| "internal" \| "nfc" \| "smart-card" \| "usb"[] | yes | 0–16 items |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### PATCH /api/v1/auth/passkeys/{passkeyId}

Rename one of the caller's passkeys (404 for any id that is not one of them)

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — A user renames one of their own passkeys.
- Rate limit: `THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `PasskeysController_renamePasskey` · [source](../../../apps/api/src/contexts/identity/presentation/http/passkeys.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `passkeyId` | path | string (uuid) | yes |  |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `name` | string | yes | length 1–64 |

**Response 200 OK** (`application/json`) — The renamed passkey

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.backedUp` | boolean | yes |  |
| `data.createdAt` | integer | yes |  |
| `data.deviceType` | "SINGLE_DEVICE" \| "MULTI_DEVICE" | yes |  |
| `data.id` | string (uuid) | yes |  |
| `data.lastUsedAt` | integer \| null | yes |  |
| `data.name` | string | yes | length 1–64 |
| `data.transports` | "ble" \| "cable" \| "hybrid" \| "internal" \| "nfc" \| "smart-card" \| "usb"[] | yes | 0–16 items |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### DELETE /api/v1/auth/passkeys/{passkeyId}

Remove one of the caller's passkeys (soft delete; the owner is emailed; 404 for any id that is not one of them)

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — A user removes one of their own passkeys.
- Rate limit: `THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `PasskeysController_removePasskey` · [source](../../../apps/api/src/contexts/identity/presentation/http/passkeys.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `passkeyId` | path | string (uuid) | yes |  |

**Response 200 OK** (`application/json`) — The passkey is removed

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### GET /api/v1/auth/passkeys/app-associations

The Android and iOS apps allowed to use this site's passkeys: the bodies of the web app's assetlinks.json and apple-app-site-association

- **Public** — no session required.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `PasskeysController_appAssociations` · [source](../../../apps/api/src/contexts/identity/presentation/http/passkeys.controller.ts)

**Response 200 OK** (`application/json`) — Digital Asset Links statements and the webcredentials app ids (empty when no app is configured)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.appleAppSiteAssociation` | object | yes |  |
| `data.appleAppSiteAssociation.webcredentials` | object | yes |  |
| `data.appleAppSiteAssociation.webcredentials.apps` | string[] | yes |  |
| `data.assetLinks` | object[] | yes |  |
| `data.assetLinks[].relation` | string[] | yes | 1–∞ items |
| `data.assetLinks[].target` | object | yes |  |
| `data.assetLinks[].target.namespace` | "android_app" | yes |  |
| `data.assetLinks[].target.package_name` | string | yes | at least 1 characters |
| `data.assetLinks[].target.sha256_cert_fingerprints` | string[] | yes | 1–∞ items |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/passkeys/registration

Finish adding a passkey with the browser's registration response (the owner is emailed)

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — A user adds a passkey to their own account.
- Rate limit: `THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `PasskeysController_completeRegistration` · [source](../../../apps/api/src/contexts/identity/presentation/http/passkeys.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `challengeId` | string (uuid) | yes |  |
| `name` | string | yes | length 1–64 |
| `response` | object | yes |  |
| `response.authenticatorAttachment` | "platform" \| "cross-platform" | no |  |
| `response.clientExtensionResults` | object | yes |  |
| `response.clientExtensionResults.credProps` | object | no |  |
| `response.clientExtensionResults.credProps.rk` | boolean | no |  |
| `response.id` | string | yes | length 1–1364; pattern `^[A-Za-z0-9_-]+$` |
| `response.rawId` | string | yes | length 1–1364; pattern `^[A-Za-z0-9_-]+$` |
| `response.response` | object | yes |  |
| `response.response.attestationObject` | string | yes | length 1–16384; pattern `^[A-Za-z0-9_-]+$` |
| `response.response.authenticatorData` | string | no | length 1–16384; pattern `^[A-Za-z0-9_-]+$` |
| `response.response.clientDataJSON` | string | yes | length 1–16384; pattern `^[A-Za-z0-9_-]+$` |
| `response.response.publicKey` | string | no | length 1–16384; pattern `^[A-Za-z0-9_-]+$` |
| `response.response.publicKeyAlgorithm` | integer | no | min -9007199254740991 |
| `response.response.transports` | string[] | no | 0–16 items |
| `response.type` | "public-key" | yes |  |

**Response 201 Created** (`application/json`) — The new passkey

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.backedUp` | boolean | yes |  |
| `data.createdAt` | integer | yes |  |
| `data.deviceType` | "SINGLE_DEVICE" \| "MULTI_DEVICE" | yes |  |
| `data.id` | string (uuid) | yes |  |
| `data.lastUsedAt` | integer \| null | yes |  |
| `data.name` | string | yes | length 1–64 |
| `data.transports` | "ble" \| "cable" \| "hybrid" \| "internal" \| "nfc" \| "smart-card" \| "usb"[] | yes | 0–16 items |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | — | The challenge expired or was used, or the response did not verify |
| 409 | — | CONFLICT — this credential is already registered |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/passkeys/registration/options

Start adding a passkey: confirm the password, get the navigator.credentials.create() options

Stores a single-use challenge (5 minutes). 401 for a wrong password; 403 during impersonation; 400 when the account already holds 20 passkeys.

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — A user starts adding a passkey to their own account.
- Rate limit: 5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `PasskeysController_startRegistration` · [source](../../../apps/api/src/contexts/identity/presentation/http/passkeys.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `password` | string | yes | at least 1 characters |

**Response 201 Created** (`application/json`) — The creation options and the id of their challenge

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.challengeId` | string (uuid) | yes |  |
| `data.options` | object | yes |  |
| `data.options.attestation` | "none" \| "indirect" \| "direct" \| "enterprise" | no |  |
| `data.options.authenticatorSelection` | object | no |  |
| `data.options.authenticatorSelection.authenticatorAttachment` | "platform" \| "cross-platform" | no |  |
| `data.options.authenticatorSelection.requireResidentKey` | boolean | no |  |
| `data.options.authenticatorSelection.residentKey` | "discouraged" \| "preferred" \| "required" | no |  |
| `data.options.authenticatorSelection.userVerification` | "required" \| "preferred" \| "discouraged" | no |  |
| `data.options.challenge` | string | yes | length 1–128; pattern `^[A-Za-z0-9_-]+$` |
| `data.options.excludeCredentials` | object[] | no | 0–20 items |
| `data.options.excludeCredentials[].id` | string | yes | length 1–1364; pattern `^[A-Za-z0-9_-]+$` |
| `data.options.excludeCredentials[].transports` | "ble" \| "cable" \| "hybrid" \| "internal" \| "nfc" \| "smart-card" \| "usb"[] | no | 0–16 items |
| `data.options.excludeCredentials[].type` | "public-key" | yes |  |
| `data.options.extensions` | object | no |  |
| `data.options.extensions.credProps` | boolean | no |  |
| `data.options.hints` | "hybrid" \| "security-key" \| "client-device"[] | no |  |
| `data.options.pubKeyCredParams` | object[] | yes | 1–8 items |
| `data.options.pubKeyCredParams[].alg` | integer | yes | min -9007199254740991 |
| `data.options.pubKeyCredParams[].type` | "public-key" | yes |  |
| `data.options.rp` | object | yes |  |
| `data.options.rp.id` | string | no | length 1–253 |
| `data.options.rp.name` | string | yes | length 1–256 |
| `data.options.timeout` | integer | no |  |
| `data.options.user` | object | yes |  |
| `data.options.user.displayName` | string | yes | at most 256 characters |
| `data.options.user.id` | string | yes | length 1–86; pattern `^[A-Za-z0-9_-]+$` |
| `data.options.user.name` | string | yes | length 1–256 |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### GET /api/v1/auth/permissions

Get the current session's roles and permissions

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_getSessionPermissions` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Response 200 OK** (`application/json`) — Session RBAC payload

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.capabilities` | string[] | yes |  |
| `data.enrollmentReason` | "email_verification" \| "mfa_enrollment" | no |  |
| `data.hasAdminAccess` | boolean | yes |  |
| `data.isImpersonating` | boolean | no |  |
| `data.originalUserId` | string | no |  |
| `data.permissions` | object[] | yes |  |
| `data.permissions[].action` | string | yes |  |
| `data.permissions[].description` | string \| null | yes |  |
| `data.permissions[].group` | string \| null | yes |  |
| `data.permissions[].id` | string | yes |  |
| `data.permissions[].resource` | string | yes |  |
| `data.roles` | object[] | yes |  |
| `data.roles[].description` | string \| null | yes |  |
| `data.roles[].id` | string | yes |  |
| `data.roles[].name` | string | yes |  |
| `data.sessionScope` | "full" \| "restricted" | yes |  |
| `data.tokenVersion` | integer | yes | min -9007199254740991 |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | — | Access token missing / invalid |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
GET /api/v1/auth/permissions
X-Client-Type: admin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "roles": [
      {
        "id": "01a1827f-3e02-717f-ac24-73bb188aaf71",
        "name": "SuperAdmin",
        "description": "Full system access (platform operator)"
      }
    ],
    "permissions": [
      {
        "id": "01a1827f-3dc9-7230-ae34-eb1c3f76e1b6",
        "action": "CREATE",
        "resource": "USER",
        "description": "Create new users",
        "group": "User Management"
      },
      {
        "id": "01a1827f-3dca-7779-86bc-2184af730a53",
        "action": "READ",
        "resource": "USER",
        "description": "View user details",
        "group": "User Management"
      }
    ],
    "tokenVersion": 0,
    "hasAdminAccess": true,
    "capabilities": [
      "platform:user.create",
      "platform:user.read"
    ],
    "sessionScope": "full"
  },
  "meta": {
    "correlationId": "-5nuiT2DlCCsReuPzbLVl",
    "timestamp": 1793190840385
  }
}
```

### GET /api/v1/auth/preferences

The signed-in user's preferences; a key that is absent uses the page's default

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `READ:PROFILE (own record only)` — A user reads their own preferences.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `PreferencesController_list` · [source](../../../apps/api/src/contexts/identity/presentation/http/preferences.controller.ts)

**Response 200 OK** (`application/json`) — The stored preferences the registry still accepts

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.preferences` | object[] | yes |  |
| `data.preferences[].key` | "board.planning.groupBy" \| "board.execution.groupBy" \| "board.execution.showSubtasks" | yes |  |
| `data.preferences[].value` | "none" \| "epic" \| "feature" \| "story" \| boolean | yes |  |
| `data.preferences[].version` | integer | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### PUT /api/v1/auth/preferences/{key}

Remember one choice

400 when the key does not accept the value (the shared preference registry).

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:PROFILE (own record only)` — A user remembers one of their own choices.
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `PreferencesController_set` · [source](../../../apps/api/src/contexts/identity/presentation/http/preferences.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `key` | path | "board.planning.groupBy" \| "board.execution.groupBy" \| "board.execution.showSubtasks" | yes |  |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | "none" \| "epic" \| "feature" \| "story" \| boolean | yes |  |

**Response 200 OK** (`application/json`) — The stored preference, with its new version

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.key` | "board.planning.groupBy" \| "board.execution.groupBy" \| "board.execution.showSubtasks" | yes |  |
| `data.value` | "none" \| "epic" \| "feature" \| "story" \| boolean | yes |  |
| `data.version` | integer | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### DELETE /api/v1/auth/preferences/{key}

Reset one choice to the default (soft delete); answers the preferences left

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:PROFILE (own record only)` — A user resets one of their own choices to the default.
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `PreferencesController_reset` · [source](../../../apps/api/src/contexts/identity/presentation/http/preferences.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `key` | path | "board.planning.groupBy" \| "board.execution.groupBy" \| "board.execution.showSubtasks" | yes |  |

**Response 200 OK** (`application/json`) — The preferences left

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.preferences` | object[] | yes |  |
| `data.preferences[].key` | "board.planning.groupBy" \| "board.execution.groupBy" \| "board.execution.showSubtasks" | yes |  |
| `data.preferences[].value` | "none" \| "epic" \| "feature" \| "story" \| boolean | yes |  |
| `data.preferences[].version` | integer | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### GET /api/v1/auth/profile

Get the signed-in user's own profile (name, avatar, optimistic-lock version)

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `READ:PROFILE (own record only)` — A user reads their own profile.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `ProfileController_getOwnProfile` · [source](../../../apps/api/src/contexts/identity/presentation/http/profile.controller.ts)

**Response 200 OK** (`application/json`) — The signed-in user's own profile

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.avatar` | object \| null | yes | The live avatar, or null when the user has none |
| `data.avatar.fileId` | string (uuid) | yes | The stored file (`GET /files/:fileId`, `DELETE /files/:fileId`) |
| `data.avatar.sources` | object[] | yes | Its served sizes, smallest first, for `srcset` (empty for an avatar uploaded before avatars had renditions) |
| `data.avatar.sources[].url` | string (uri) | yes |  |
| `data.avatar.sources[].width` | integer | yes |  |
| `data.avatar.updatedAt` | integer | yes | When this avatar was bound to the profile (epoch ms) |
| `data.avatar.url` | string (uri) | yes | Public URL of the avatar image |
| `data.createdAt` | integer | yes |  |
| `data.email` | string | yes | Sign-in email (read-only here) |
| `data.fullName` | string | yes |  |
| `data.id` | string (uuid) | yes |  |
| `data.language` | "en" \| "ms" \| "zh-Hans" \| "ta" | yes | The language the person chose (enhancement 5.2): the apps and their notifications use it |
| `data.updatedAt` | integer | yes |  |
| `data.version` | integer | yes | Optimistic-lock token: send it back with `PATCH /auth/profile` |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
GET /api/v1/auth/profile
X-Client-Type: admin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "id": "01a1827f-433b-7236-8894-c37cafdb5f34",
    "email": "superadmin@example.com",
    "fullName": "Super Admin",
    "avatar": null,
    "version": 0,
    "createdAt": 1791508835855,
    "updatedAt": 1793190818486
  },
  "meta": {
    "correlationId": "HS2QZqFcd9wHaZU0ux98U",
    "timestamp": 1793190840621
  }
}
```

### PATCH /api/v1/auth/profile

Edit the signed-in user's own profile

Send the `version` read from GET /auth/profile: the change applies only while the profile is still at that version (409 CONFLICT otherwise — reload and retry). Refused (403 PROFILE_UPDATE_DURING_IMPERSONATION) for an impersonation session. The avatar is managed through /files (category USER_AVATAR).

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:PROFILE (own record only)` — A user edits their own profile (never during impersonation).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `ProfileController_updateOwnProfile` · [source](../../../apps/api/src/contexts/identity/presentation/http/profile.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `fullName` | string | no | The user's full name (trimmed) |
| `version` | integer | yes | The profile `version` this edit is based on (optimistic lock) |

**Response 200 OK** (`application/json`) — The updated profile, with its new version

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.avatar` | object \| null | yes | The live avatar, or null when the user has none |
| `data.avatar.fileId` | string (uuid) | yes | The stored file (`GET /files/:fileId`, `DELETE /files/:fileId`) |
| `data.avatar.sources` | object[] | yes | Its served sizes, smallest first, for `srcset` (empty for an avatar uploaded before avatars had renditions) |
| `data.avatar.sources[].url` | string (uri) | yes |  |
| `data.avatar.sources[].width` | integer | yes |  |
| `data.avatar.updatedAt` | integer | yes | When this avatar was bound to the profile (epoch ms) |
| `data.avatar.url` | string (uri) | yes | Public URL of the avatar image |
| `data.createdAt` | integer | yes |  |
| `data.email` | string | yes | Sign-in email (read-only here) |
| `data.fullName` | string | yes |  |
| `data.id` | string (uuid) | yes |  |
| `data.language` | "en" \| "ms" \| "zh-Hans" \| "ta" | yes | The language the person chose (enhancement 5.2): the apps and their notifications use it |
| `data.updatedAt` | integer | yes |  |
| `data.version` | integer | yes | Optimistic-lock token: send it back with `PATCH /auth/profile` |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 409 | `CONFLICT` | Stated in the endpoint description. |
| 403 | `PROFILE_UPDATE_DURING_IMPERSONATION` | Stated in the endpoint description. |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
PATCH /api/v1/auth/profile
X-Client-Type: admin
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{
  "fullName": "Super Admin",
  "version": 0
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "id": "01a1827f-433b-7236-8894-c37cafdb5f34",
    "email": "superadmin@example.com",
    "fullName": "Super Admin",
    "avatar": null,
    "version": 1,
    "createdAt": 1791508835855,
    "updatedAt": 1793190840647
  },
  "meta": {
    "correlationId": "kCJ-HaLgPQNPdroYFf1UR",
    "timestamp": 1793190840706
  }
}
```

### PUT /api/v1/auth/profile/language

Save the signed-in user's language

The language the apps open in after sign-in (on a device that hasn't chosen one) and notifications are written in (enhancement 5.2). The latest choice wins; it doesn't change the profile `version`. Refused (403 PROFILE_UPDATE_DURING_IMPERSONATION) for an impersonation session.

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:PROFILE (own record only)` — A user saves their own language (never during impersonation).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `ProfileController_setOwnLanguage` · [source](../../../apps/api/src/contexts/identity/presentation/http/profile.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `language` | "en" \| "ms" \| "zh-Hans" \| "ta" | yes | A shipped language: en, ms, zh-Hans or ta |

**Response 200 OK** (`application/json`) — The profile, with its language

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.avatar` | object \| null | yes | The live avatar, or null when the user has none |
| `data.avatar.fileId` | string (uuid) | yes | The stored file (`GET /files/:fileId`, `DELETE /files/:fileId`) |
| `data.avatar.sources` | object[] | yes | Its served sizes, smallest first, for `srcset` (empty for an avatar uploaded before avatars had renditions) |
| `data.avatar.sources[].url` | string (uri) | yes |  |
| `data.avatar.sources[].width` | integer | yes |  |
| `data.avatar.updatedAt` | integer | yes | When this avatar was bound to the profile (epoch ms) |
| `data.avatar.url` | string (uri) | yes | Public URL of the avatar image |
| `data.createdAt` | integer | yes |  |
| `data.email` | string | yes | Sign-in email (read-only here) |
| `data.fullName` | string | yes |  |
| `data.id` | string (uuid) | yes |  |
| `data.language` | "en" \| "ms" \| "zh-Hans" \| "ta" | yes | The language the person chose (enhancement 5.2): the apps and their notifications use it |
| `data.updatedAt` | integer | yes |  |
| `data.version` | integer | yes | Optimistic-lock token: send it back with `PATCH /auth/profile` |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 403 | `PROFILE_UPDATE_DURING_IMPERSONATION` | Stated in the endpoint description. |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/resend-verification

Resend email verification link

- **Public** — no session required.
- Rate limit: 3 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_resendVerification` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `client_type` | query | "web" \| "admin" \| "merchant" \| "mobile" | no | Which frontend initiated the action (fallback for the X-Client-Type header). |
| `x-client-type` | header | string | no | Set to 'merchant' so the verification link targets the merchant app. Defaults to the web app. |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `email` | string (email) | yes | The email address to resend verification to; at most 100 characters |

**Response 200 OK** (`application/json`) — Verification email resent

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as no session.

```http
POST /api/v1/auth/resend-verification
X-Client-Type: web
X-Mutation-Intent: same-origin
Content-Type: application/json

{
  "email": "alice.johnson@example.com"
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "If an account with that email exists, a verification email has been sent."
  },
  "meta": {
    "correlationId": "vHac696484AEHync4KPmG",
    "timestamp": 1793190840904
  }
}
```

### POST /api/v1/auth/reset-password

Reset password using a valid reset token

- **Public** — no session required.
- Rate limit: 5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_resetPassword` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `password` | string | yes | New password (min 8 chars, upper+lower+number+special); at least 8 characters |
| `token` | string | yes | The password reset token received via email; at least 1 characters |

**Response 200 OK** (`application/json`) — Password reset successful

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | — | Invalid or expired reset token |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as no session.

```http
POST /api/v1/auth/reset-password
X-Client-Type: web
X-Mutation-Intent: same-origin
Content-Type: application/json

{
  "token": "<redacted: one-time secret>",
  "password": "Isla@123-Reset"
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "Password has been reset successfully. Please log in with your new password."
  },
  "meta": {
    "correlationId": "KKiVLnXYB7phsAM_8pC6W",
    "timestamp": 1793190842160
  }
}
```

### POST /api/v1/auth/signup

Register a new user account

- **Public** — no session required.
- Rate limit: 3 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_signup` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `client_type` | query | "web" \| "admin" \| "merchant" \| "mobile" | no | Which frontend initiated the action (fallback for the X-Client-Type header). |
| `x-client-type` | header | string | no | Set to 'merchant' so the verification link targets the merchant app. Defaults to the web app. |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `email` | string (email) | yes | at most 100 characters |
| `fullName` | string | yes | User's full name; at least 2 characters |
| `password` | string | yes | User password (must meet complexity requirements); at least 8 characters |
| `referralCode` | string \| null | no | Optional signup referral code from another user (consumer web signup only); at most 8 characters |

**Response 201 Created** (`application/json`) — User registered

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 409 | — | Email already in use |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as signup (web app). Signs up the seed's pending Jonker Street Kitchen invitee (pending.invite@melaka-rewards.demo), who has no account yet.

```http
POST /api/v1/auth/signup
X-Client-Type: web
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{
  "email": "pending.invite@melaka-rewards.demo",
  "fullName": "Nyonya Pending Invitee",
  "password": "Nyonya@123"
}
```

Response `201 Created` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "If this email is available, check your inbox for verification instructions."
  },
  "meta": {
    "correlationId": "jV9oOt4YPrfKGX_8gooqD",
    "timestamp": 1793190843608
  }
}
```

### GET /api/v1/auth/signup-referrals/dashboard

Referrer dashboard: current code and shareability

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `SignupReferralController_dashboard` · [source](../../../apps/api/src/contexts/referrals/presentation/http/signup-referral.controller.ts)

**Response 200 OK** (`application/json`) — Signup referral code state

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.code` | string \| null | yes | exactly 8 characters |
| `data.codeState` | "active" \| "expired" \| "unavailable" \| "pending" | yes |  |
| `data.expiresAt` | integer \| null | yes |  |
| `data.shareable` | boolean | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### GET /api/v1/auth/signup-referrals/referees

People who registered with the caller's referral code

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `SignupReferralController_referees` · [source](../../../apps/api/src/contexts/referrals/presentation/http/signup-referral.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `page` | query | integer | no | Page number (1-indexed) for offset pagination |
| `limit` | query | integer | no | Page size (default 20, max 100) |
| `cursor` | query | string | no | Opaque keyset cursor from the previous response's `meta.nextCursor`. Only valid with the default sort order. |
| `sort` | query | string | no | Comma-separated sort fields, `-` prefix = descending (max 3). Sortable: createdAt. Default: -createdAt |
| `filter` | query | object | no | Filters as `filter[field]=value` or `filter[field][operator]=value`. Filterable: none |

**Response 200 OK** (`application/json`) — Signup referral referees

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data` | object[] | yes |  |
| `data[].createdAt` | integer | yes |  |
| `data[].fullName` | string | yes |  |
| `data[].status` | "not_redeemed" \| "redeemed" | yes |  |
| `meta.hasNext` | boolean | yes | Whether a next page exists |
| `meta.hasPrevious` | boolean | yes | Whether a previous page exists |
| `meta.limit` | integer | yes | Items per page; range 1–100 |
| `meta.nextCursor` | string \| null | yes | Opaque cursor for the next page, or null when there are no more rows |
| `meta.page` | integer | yes | Current page (1-indexed); min 1 |
| `meta.total` | integer | yes | Total rows matching the current filters |
| `meta.totalIsCapped` | boolean | no | True when `total` is a lower bound: counting stopped at the list's cap, so there are at least this many rows (page through with `nextCursor`). Absent or false: `total` is exact. |
| `meta.totalPages` | integer | yes | Total pages for the current filters and page size; min 1 |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/social/complete

Complete a social sign-in with what the provider sent back and the kept binding

- **Public** — no session required.
- Rate limit: 5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `SocialSignInController_complete` · [source](../../../apps/api/src/contexts/identity/presentation/http/social-sign-in.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `client_type` | query | "web" \| "admin" \| "merchant" \| "mobile" | no | Which frontend initiated the action (fallback for the X-Client-Type header). |
| `x-client-type` | header | string | no | The app signing in, exactly as for POST /auth/login: 'admin' or 'merchant' apply their sign-in gates and return to that app's callback page; 'mobile' returns to the deep link in the body and delivers tokens in the body. |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `binding` | string | yes | The secret `start` answered; exactly 64 characters; pattern `^[0-9a-f]+$` |
| `code` | string | yes | The authorization code the provider sent back; length 1–2048 |
| `state` | string | yes | The `state` the provider sent back; exactly 64 characters; pattern `^[0-9a-f]+$` |

**Response 201 Created** (`application/json`) — Login result — browser client types: tokens set as httpOnly cookies, never in the body; client type mobile: tokens returned in the body with tokenTransport: body

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.⟨shape 1⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 1⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 1⟩ message` | string | yes |  |
| `data.⟨shape 1⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 1⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 1⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 1⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 1⟩ user` | object | no |  |
| `data.⟨shape 1⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 1⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 1⟩ user.email` | string | yes |  |
| `data.⟨shape 1⟩ user.fullName` | string | yes |  |
| `data.⟨shape 1⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 1⟩ user.id` | string | yes |  |
| `data.⟨shape 1⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 1⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 1⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 1⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 1⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 1⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 1⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 1⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 1⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 2⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 2⟩ message` | string | yes |  |
| `data.⟨shape 2⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 2⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 2⟩ user` | object | no |  |
| `data.⟨shape 2⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 2⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 2⟩ user.email` | string | yes |  |
| `data.⟨shape 2⟩ user.fullName` | string | yes |  |
| `data.⟨shape 2⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 2⟩ user.id` | string | yes |  |
| `data.⟨shape 2⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 2⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 2⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 2⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 2⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 2⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 2⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 2⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 2⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 3⟩ message` | string | yes |  |
| `data.⟨shape 3⟩ passkeyAvailable` | boolean | yes |  |
| `data.⟨shape 3⟩ requiresTwoFactor` | true | yes |  |
| `data.⟨shape 3⟩ tempToken` | string | yes | at least 1 characters |
| `data.⟨shape 4⟩ message` | string | yes |  |
| `data.⟨shape 4⟩ requiresVerification` | true | yes |  |
| `data.⟨shape 4⟩ verificationId` | string | yes | at least 1 characters |
| `data.⟨shape 5⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 5⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 5⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 5⟩ user` | object | yes |  |
| `data.⟨shape 5⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 5⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 5⟩ user.email` | string | yes |  |
| `data.⟨shape 5⟩ user.fullName` | string | yes |  |
| `data.⟨shape 5⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 5⟩ user.id` | string | yes |  |
| `data.⟨shape 5⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 5⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 5⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 5⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 5⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 5⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 5⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 5⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 5⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 6⟩ user` | object | yes |  |
| `data.⟨shape 6⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 6⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 6⟩ user.email` | string | yes |  |
| `data.⟨shape 6⟩ user.fullName` | string | yes |  |
| `data.⟨shape 6⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 6⟩ user.id` | string | yes |  |
| `data.⟨shape 6⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 6⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 6⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 6⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 6⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 6⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 6⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 6⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 6⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | — | The sign-in could not be completed, or the provider account is linked to no account |
| 502 | — | The provider could not be reached |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### GET /api/v1/auth/social/identities

List the provider accounts linked to the caller's account, oldest first

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `READ:USER (own record only)` — A user lists the sign-in providers linked to their own account.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `SocialSignInController_listIdentities` · [source](../../../apps/api/src/contexts/identity/presentation/http/social-sign-in.controller.ts)

**Response 200 OK** (`application/json`) — The caller's linked provider accounts

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.identities` | object[] | yes |  |
| `data.identities[].displayName` | string \| null | yes |  |
| `data.identities[].email` | string \| null | yes |  |
| `data.identities[].id` | string (uuid) | yes |  |
| `data.identities[].lastSignInAt` | integer \| null | yes |  |
| `data.identities[].linkedAt` | integer | yes |  |
| `data.identities[].provider` | "GOOGLE" \| "APPLE" \| "MICROSOFT" \| "GITHUB" \| "FACEBOOK" | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### DELETE /api/v1/auth/social/identities/{identityId}

Unlink one of the caller's provider accounts (soft delete; 404 for any id that is not one of them)

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — A user unlinks a sign-in provider from their own account.
- Rate limit: `THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `SocialSignInController_unlinkIdentity` · [source](../../../apps/api/src/contexts/identity/presentation/http/social-sign-in.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `identityId` | path | string (uuid) | yes |  |

**Response 200 OK** (`application/json`) — The provider account is unlinked

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/social/link/complete

Complete linking a provider to the caller's account

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — A user links a sign-in provider to their own account.
- Rate limit: `THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `SocialSignInController_completeLink` · [source](../../../apps/api/src/contexts/identity/presentation/http/social-sign-in.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `binding` | string | yes | The secret `start` answered; exactly 64 characters; pattern `^[0-9a-f]+$` |
| `code` | string | yes | The authorization code the provider sent back; length 1–2048 |
| `state` | string | yes | The `state` the provider sent back; exactly 64 characters; pattern `^[0-9a-f]+$` |

**Response 201 Created** (`application/json`) — The new link

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.displayName` | string \| null | yes |  |
| `data.email` | string \| null | yes |  |
| `data.id` | string (uuid) | yes |  |
| `data.lastSignInAt` | integer \| null | yes |  |
| `data.linkedAt` | integer | yes |  |
| `data.provider` | "GOOGLE" \| "APPLE" \| "MICROSOFT" \| "GITHUB" \| "FACEBOOK" | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | — | The link could not be completed |
| 409 | — | CONFLICT — this provider account is already linked |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/social/link/start

Start linking a provider to the caller's account (403 during impersonation)

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — A user starts linking a sign-in provider to their own account.
- Rate limit: `THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `SocialSignInController_startLink` · [source](../../../apps/api/src/contexts/identity/presentation/http/social-sign-in.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `x-client-type` | header | string | no | The app signing in, exactly as for POST /auth/login: 'admin' or 'merchant' apply their sign-in gates and return to that app's callback page; 'mobile' returns to the deep link in the body and delivers tokens in the body. |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `provider` | "GOOGLE" \| "APPLE" \| "MICROSOFT" \| "GITHUB" \| "FACEBOOK" | yes |  |
| `returnUrl` | string | no | The phone app's callback deep link (mobile only); at most 2048 characters |

**Response 201 Created** (`application/json`) — Open the URL; keep the binding

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.authorizationUrl` | string (uri) | yes | Open this URL: the provider's sign-in page |
| `data.binding` | string | yes | Keep it (session storage, app memory) and send it back with the code; exactly 64 characters; pattern `^[0-9a-f]+$` |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### GET /api/v1/auth/social/providers

The sign-in providers this deployment offers, in button order (empty when none is configured)

- **Public** — no session required.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `SocialSignInController_providers` · [source](../../../apps/api/src/contexts/identity/presentation/http/social-sign-in.controller.ts)

**Response 200 OK** (`application/json`) — The configured providers

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.providers` | "GOOGLE" \| "APPLE" \| "MICROSOFT" \| "GITHUB" \| "FACEBOOK"[] | yes | 0–5 items |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### GET /api/v1/auth/social/return

The provider's redirect URI: sends the person back to the app that started the sign-in (303)

- **Public** — no session required.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `SocialSignInController_returnByQuery` · [source](../../../apps/api/src/contexts/identity/presentation/http/social-sign-in.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `state` | query | string | no |  |
| `code` | query | string | no |  |
| `error` | query | string | no |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 303 | — | To the app's callback page (or the phone's deep link) with the state and the code or error |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/social/return

The provider's redirect URI for a form post (Apple's `response_mode=form_post`): as GET, 303 to the app

- **Public** — no session required.
- Rate limit: 5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `SocialSignInController_returnByFormPost` · [source](../../../apps/api/src/contexts/identity/presentation/http/social-sign-in.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `code` | string | no | at most 4096 characters |
| `error` | string | no | at most 4096 characters |
| `state` | string | no | at most 4096 characters |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 303 | — | As GET, for Apple's form post |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/social/start

Start a social sign-in: answers the provider's URL and the binding secret the page keeps until it returns

- **Public** — no session required.
- Rate limit: 5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `SocialSignInController_start` · [source](../../../apps/api/src/contexts/identity/presentation/http/social-sign-in.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `client_type` | query | "web" \| "admin" \| "merchant" \| "mobile" | no | Which frontend initiated the action (fallback for the X-Client-Type header). |
| `x-client-type` | header | string | no | The app signing in, exactly as for POST /auth/login: 'admin' or 'merchant' apply their sign-in gates and return to that app's callback page; 'mobile' returns to the deep link in the body and delivers tokens in the body. |

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `provider` | "GOOGLE" \| "APPLE" \| "MICROSOFT" \| "GITHUB" \| "FACEBOOK" | yes |  |
| `returnUrl` | string | no | The phone app's callback deep link (mobile only); at most 2048 characters |

**Response 201 Created** (`application/json`) — Open the URL; keep the binding

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.authorizationUrl` | string (uri) | yes | Open this URL: the provider's sign-in page |
| `data.binding` | string | yes | Keep it (session storage, app memory) and send it back with the code; exactly 64 characters; pattern `^[0-9a-f]+$` |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 404 | — | The provider is not configured |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/auth/validate-reset-token

Validate a password reset token without consuming it

- **Public** — no session required.
- Rate limit: 10 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_validateResetToken` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `token` | string | yes | at least 1 characters |

**Response 200 OK** (`application/json`) — Whether the reset token is valid

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.valid` | boolean | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as no session.

```http
POST /api/v1/auth/validate-reset-token
X-Client-Type: web
X-Mutation-Intent: same-origin
Content-Type: application/json

{
  "token": "<redacted: one-time secret>"
}
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "valid": true
  },
  "meta": {
    "correlationId": "YxvG67JACmmDRi4voM0ie",
    "timestamp": 1793190841551
  }
}
```

### POST /api/v1/auth/verify-email

Verify email address using a verification token

- **Public** — no session required.
- Rate limit: 3 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_verifyEmail` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `token` | string | yes | at least 1 characters |

**Response 201 Created** (`application/json`) — Email verified

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.alreadyVerified` | boolean | yes |  |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as no session.

```http
POST /api/v1/auth/verify-email
X-Client-Type: web
X-Mutation-Intent: same-origin
Content-Type: application/json

{
  "token": "<redacted: one-time secret>"
}
```

Response `201 Created` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "Email verified successfully",
    "alreadyVerified": false
  },
  "meta": {
    "correlationId": "1yQUog-pmrxICll3skEdx",
    "timestamp": 1793190840929
  }
}
```

### POST /api/v1/auth/verify-login

Complete login with an email verification code

- **Public** — no session required.
- Rate limit: 10 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `AuthController_verifyLogin` · [source](../../../apps/api/src/contexts/identity/presentation/http/auth.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `code` | string | yes | exactly 6 characters; pattern `^\d{6}$` |
| `verificationId` | string | yes | at least 1 characters |

**Response 200 OK** (`application/json`) — Login result after verification — browser client types: tokens set as httpOnly cookies, never in the body; client type mobile: tokens returned in the body with tokenTransport: body

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.⟨shape 1⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 1⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 1⟩ message` | string | yes |  |
| `data.⟨shape 1⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 1⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 1⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 1⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 1⟩ user` | object | no |  |
| `data.⟨shape 1⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 1⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 1⟩ user.email` | string | yes |  |
| `data.⟨shape 1⟩ user.fullName` | string | yes |  |
| `data.⟨shape 1⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 1⟩ user.id` | string | yes |  |
| `data.⟨shape 1⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 1⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 1⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 1⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 1⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 1⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 1⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 1⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 1⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 1⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 2⟩ enrollmentReason` | "email_verification" \| "mfa_enrollment" | yes |  |
| `data.⟨shape 2⟩ message` | string | yes |  |
| `data.⟨shape 2⟩ requiresEnrollment` | true | yes |  |
| `data.⟨shape 2⟩ tenantSlug` | string | no | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data.⟨shape 2⟩ user` | object | no |  |
| `data.⟨shape 2⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 2⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 2⟩ user.email` | string | yes |  |
| `data.⟨shape 2⟩ user.fullName` | string | yes |  |
| `data.⟨shape 2⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 2⟩ user.id` | string | yes |  |
| `data.⟨shape 2⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 2⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 2⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 2⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 2⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 2⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 2⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 2⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 2⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 2⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 3⟩ message` | string | yes |  |
| `data.⟨shape 3⟩ passkeyAvailable` | boolean | yes |  |
| `data.⟨shape 3⟩ requiresTwoFactor` | true | yes |  |
| `data.⟨shape 3⟩ tempToken` | string | yes | at least 1 characters |
| `data.⟨shape 4⟩ message` | string | yes |  |
| `data.⟨shape 4⟩ requiresVerification` | true | yes |  |
| `data.⟨shape 4⟩ verificationId` | string | yes | at least 1 characters |
| `data.⟨shape 5⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 5⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 5⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 5⟩ user` | object | yes |  |
| `data.⟨shape 5⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 5⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 5⟩ user.email` | string | yes |  |
| `data.⟨shape 5⟩ user.fullName` | string | yes |  |
| `data.⟨shape 5⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 5⟩ user.id` | string | yes |  |
| `data.⟨shape 5⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 5⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 5⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 5⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 5⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 5⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 5⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 5⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 5⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 5⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |
| `data.⟨shape 6⟩ user` | object | yes |  |
| `data.⟨shape 6⟩ user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.⟨shape 6⟩ user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.⟨shape 6⟩ user.email` | string | yes |  |
| `data.⟨shape 6⟩ user.fullName` | string | yes |  |
| `data.⟨shape 6⟩ user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.⟨shape 6⟩ user.id` | string | yes |  |
| `data.⟨shape 6⟩ user.isActive` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.⟨shape 6⟩ user.isEmailVerified` | boolean | yes |  |
| `data.⟨shape 6⟩ user.isSuperAdmin` | boolean | yes |  |
| `data.⟨shape 6⟩ user.roles` | object[] | yes |  |
| `data.⟨shape 6⟩ user.roles[].description` | string \| null | yes |  |
| `data.⟨shape 6⟩ user.roles[].id` | string | yes |  |
| `data.⟨shape 6⟩ user.roles[].name` | string | yes |  |
| `data.⟨shape 6⟩ user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.⟨shape 6⟩ user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.⟨shape 6⟩ user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!NOTE]
> No captured sample: Needs the emailed new-device code; the capture API runs with LOGIN_VERIFICATION_MODE=disabled. Request: { verificationId (from the login response), code (from the email) }.

## Sessions

### POST /api/v1/auth/logout

Logout from the current device (idempotent — always clears a browser client's auth cookies; client type mobile presents its refresh token as { refreshToken })

- **Refresh-token cookie** — sent automatically by the browser after login.
- Rate limit: `THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `SessionsController_logout` · [source](../../../apps/api/src/contexts/identity/presentation/http/sessions.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `refreshToken` | string | no | Required for client type `mobile`; must be absent for browser client types (their refresh token is the httpOnly cookie); length 1–4096 |

**Response 201 Created** (`application/json`) — Logged out from current device

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as bob.smith@example.com (web app).

```http
POST /api/v1/auth/logout
X-Client-Type: web
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `201 Created` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "Logged out successfully"
  },
  "meta": {
    "correlationId": "tgvUOgnJogoZzuyVDLMI-",
    "timestamp": 1793190872720
  }
}
```

### POST /api/v1/auth/logout-all

Logout from all devices, on every client type (refresh token: the httpOnly cookie for browser client types, { refreshToken } for client type mobile)

- **Refresh-token cookie** — sent automatically by the browser after login.
- Rate limit: `THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `SessionsController_logoutAll` · [source](../../../apps/api/src/contexts/identity/presentation/http/sessions.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `refreshToken` | string | no | Required for client type `mobile`; must be absent for browser client types (their refresh token is the httpOnly cookie); length 1–4096 |

**Response 201 Created** (`application/json`) — Logged out from all devices

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as frank.miller@example.com (admin panel).

```http
POST /api/v1/auth/logout-all
X-Client-Type: admin
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `201 Created` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "Logged out from all devices"
  },
  "meta": {
    "correlationId": "nX49C8G8P1pZH1qcmuCvF",
    "timestamp": 1793190873199
  }
}
```

### POST /api/v1/auth/refresh

Rotate the session tokens (refresh token: the httpOnly cookie for browser client types, the { refreshToken } body for client type mobile)

- **Refresh-token cookie** — sent automatically by the browser after login.
- Rate limit: 10 requests per 60 s per client IP (strict limiter).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `SessionsController_refreshToken` · [source](../../../apps/api/src/contexts/identity/presentation/http/sessions.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `refreshToken` | string | no | Required for client type `mobile`; must be absent for browser client types (their refresh token is the httpOnly cookie); length 1–4096 |

**Response 200 OK** (`application/json`) — Tokens rotated — browser client types: tokens set as httpOnly cookies, never in the body; client type mobile: tokens returned in the body with tokenTransport: body

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.⟨shape 1⟩ accessToken` | string | yes | Access token — send as `Authorization: Bearer`; length 1–8192 |
| `data.⟨shape 1⟩ message` | string | yes |  |
| `data.⟨shape 1⟩ refreshToken` | string | yes | Refresh token — present once to `POST /auth/refresh`; rotated on every use; length 1–4096 |
| `data.⟨shape 1⟩ tokenTransport` | "body" | yes | The tokens travel in this body (client type `mobile`) |
| `data.⟨shape 2⟩ message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | — | Missing, invalid, expired, reused or wrong-source refresh token |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
POST /api/v1/auth/refresh
X-Client-Type: admin
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "Tokens refreshed successfully"
  },
  "meta": {
    "correlationId": "gOeB27OgMRsHwm8GOYlSn",
    "timestamp": 1793190840534
  }
}
```

### GET /api/v1/auth/sessions

List the caller's signed-in devices (every client type), most recently active first; `isCurrent` marks this one

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `READ:USER (own record only)` — A user lists their own device sessions.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `SessionsController_getSessions` · [source](../../../apps/api/src/contexts/identity/presentation/http/sessions.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `page` | query | integer | no | Page number (1-indexed) for offset pagination |
| `limit` | query | integer | no | Page size (default 20, max 100) |
| `cursor` | query | string | no | Opaque keyset cursor from the previous response's `meta.nextCursor`. Only valid with the default sort order. |
| `sort` | query | string | no | Comma-separated sort fields, `-` prefix = descending (max 3). Sortable: lastActiveAt, createdAt. Default: -lastActiveAt |
| `filter` | query | object | no | Filters as `filter[field]=value` or `filter[field][operator]=value`. Filterable: none |

**Response 200 OK** (`application/json`) — One page of the caller's active device sessions; pagination is in `meta`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data` | object[] | yes |  |
| `data[].appVersion` | string \| null | yes | Mobile app version |
| `data[].browserName` | string \| null | yes |  |
| `data[].browserVersion` | string \| null | yes |  |
| `data[].clientType` | "web" \| "admin" \| "merchant" \| "mobile" \| null | yes |  |
| `data[].createdAt` | integer | yes |  |
| `data[].deviceModel` | string \| null | yes |  |
| `data[].deviceName` | string \| null | yes |  |
| `data[].deviceType` | "DESKTOP" \| "MOBILE" \| "TABLET" \| "BOT" \| "UNKNOWN" \| null | yes |  |
| `data[].expiresAt` | integer | yes |  |
| `data[].id` | string | yes | The session id — the `sid` of its access tokens |
| `data[].ipAddress` | string \| null | yes | IP at sign-in |
| `data[].isCurrent` | boolean | yes | This request's own session (from the access token's `sid`) |
| `data[].label` | string | yes | Display name built by the server from the device details |
| `data[].lastActiveAt` | integer | yes |  |
| `data[].lastIpAddress` | string \| null | yes | IP of the most recent refresh |
| `data[].location` | object \| null | yes |  |
| `data[].location.city` | string \| null | yes | length 1–128 |
| `data[].location.country` | string | yes | ISO 3166-1 alpha-2 country; pattern `^[A-Z]{2}$` |
| `data[].location.region` | string \| null | yes | length 1–64 |
| `data[].osName` | string \| null | yes |  |
| `data[].osVersion` | string \| null | yes |  |
| `data[].signInMethod` | "PASSWORD" \| "PASSWORD_NEW_DEVICE_CODE" \| "PASSWORD_TOTP" \| "PASSWORD_TOTP_NEW_DEVICE_CODE" \| "PASSWORD_BACKUP_CODE" \| "PASSWORD_BACKUP_CODE_NEW_DEVICE_CODE" \| "TEAM_INVITE_REGISTRATION" \| "TEAM_INVITE_REGISTRATION_NEW_DEVICE_CODE" \| "PASSWORD_PASSKEY" \| "PASSWORD_PASSKEY_NEW_DEVICE_CODE" \| … (+18 more) \| null | yes |  |
| `meta.hasNext` | boolean | yes | Whether a next page exists |
| `meta.hasPrevious` | boolean | yes | Whether a previous page exists |
| `meta.limit` | integer | yes | Items per page; range 1–100 |
| `meta.nextCursor` | string \| null | yes | Opaque cursor for the next page, or null when there are no more rows |
| `meta.page` | integer | yes | Current page (1-indexed); min 1 |
| `meta.total` | integer | yes | Total rows matching the current filters |
| `meta.totalIsCapped` | boolean | no | True when `total` is a lower bound: counting stopped at the list's cap, so there are at least this many rows (page through with `nextCursor`). Absent or false: `total` is exact. |
| `meta.totalPages` | integer | yes | Total pages for the current filters and page size; min 1 |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
GET /api/v1/auth/sessions
X-Client-Type: admin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": [
    {
      "id": "01a18280-c803-7e10-b97d-2099088ef97c",
      "label": "Node.js",
      "isCurrent": true,
      "clientType": "admin",
      "browserName": "Node.js",
      "browserVersion": null,
      "osName": null,
      "osVersion": null,
      "deviceType": "UNKNOWN",
      "deviceModel": null,
      "deviceName": null,
      "appVersion": null,
      "signInMethod": "PASSWORD",
      "ipAddress": "203.0.113.10",
      "lastIpAddress": "203.0.113.10",
      "location": null,
      "createdAt": 1793190840284,
      "lastActiveAt": 1793190840284,
      "expiresAt": 1795782840284
    },
    {
      "id": "01a18280-c644-76d2-86bf-da93dcf1b9ca",
      "label": "Node.js",
      "isCurrent": false,
      "clientType": "admin",
      "browserName": "Node.js",
      "browserVersion": null,
      "osName": null,
      "osVersion": null,
      "deviceType": "UNKNOWN",
      "deviceModel": null,
      "deviceName": null,
      "appVersion": null,
      "signInMethod": "PASSWORD",
      "ipAddress": "203.0.113.10",
      "lastIpAddress": "203.0.113.10",
      "location": null,
      "createdAt": 1793190839829,
      "lastActiveAt": 1793190839829,
      "expiresAt": 1795782839829
    }
  ],
  "meta": {
    "limit": 20,
    "total": 4,
    "page": 1,
    "totalPages": 1,
    "nextCursor": null,
    "hasNext": false,
    "hasPrevious": false,
    "correlationId": "ogsEzYqysLugPKP3GTGUS",
    "timestamp": 1793190840462
  }
}
```

### POST /api/v1/auth/sessions/{sessionId}/revoke

Sign out one of the caller's devices

Revokes one of the caller's device sessions: its refresh token stops working at once and its access tokens on their next request. Revoking the current session signs this device out (a browser's auth cookies are cleared; the mobile app drops its tokens). Idempotent. 404 SESSION_NOT_FOUND for any id that is not one of the caller's sessions; 403 SESSION_REVOKE_DURING_IMPERSONATION during impersonation.

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Policy** `UPDATE:USER (own record only)` — A user signs out one of their own devices (never during impersonation).
- Rate limit: `THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `SessionsController_revokeSession` · [source](../../../apps/api/src/contexts/identity/presentation/http/sessions.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `sessionId` | path | string (uuid) | yes |  |

**Response 201 Created** (`application/json`) — The session is revoked (or already was)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |
| `data.revokedCurrentSession` | boolean | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 403 | — | SESSION_REVOKE_DURING_IMPERSONATION — an impersonation session cannot sign out the user's devices |
| 404 | — | SESSION_NOT_FOUND — no session with that id belongs to the caller |
| 404 | `SESSION_NOT_FOUND` | Stated in the endpoint description. |
| 403 | `SESSION_REVOKE_DURING_IMPERSONATION` | Stated in the endpoint description. |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### GET /api/v1/session

Current session status (requires a valid access token)

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `SessionStatusController_getSession` · [source](../../../apps/api/src/contexts/identity/presentation/http/session-status.controller.ts)

**Response 200 OK** (`application/json`) — Authenticated session identity + token expiry

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.checkedAt` | integer | yes | Epoch ms when this status was produced (server clock) |
| `data.email` | string (email) | yes | The authenticated user's email (JWT `email`) |
| `data.expiresAt` | integer \| null | yes | Epoch ms when the current access token expires (JWT `exp`), or null when the token carries no expiry |
| `data.fullName` | string | yes | The authenticated user's full name (JWT `fullName`) |
| `data.userId` | string | yes | The authenticated user's id (JWT `sub`) |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | — | Access token missing / invalid / expired |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
GET /api/v1/session
X-Client-Type: admin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `200 OK` (application/json):

```json
{
  "success": true,
  "data": {
    "userId": "01a1827f-433b-7236-8894-c37cafdb5f34",
    "email": "superadmin@example.com",
    "fullName": "Super Admin",
    "expiresAt": 1793199840000,
    "checkedAt": 1793190840425
  },
  "meta": {
    "correlationId": "zzLv1icB_KrBzQRsQhBVm",
    "timestamp": 1793190840425
  }
}
```

## Impersonation

### POST /api/v1/auth/impersonate/{userId}

SuperAdmin: impersonate another user

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **SuperAdmin only.**
- **Permission** `CREATE:USER`.
- **Policy** `CREATE:USER` — SuperAdmin can impersonate any user.
- Requires a **verified email address**.
- Requires a **full session** (email verified and, where required, 2FA enrolled).
- Rate limit: `THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `ImpersonationController_impersonate` · [source](../../../apps/api/src/contexts/identity/presentation/http/impersonation.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `userId` | path | string (uuid) | yes |  |

**Response 201 Created** (`application/json`) — Impersonation started — the impersonation token is set as an httpOnly cookie

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.impersonating` | true | yes |  |
| `data.message` | string | yes |  |
| `data.originalUserId` | string | yes |  |
| `data.user` | object | yes |  |
| `data.user.createdAt` | integer | yes | Epoch milliseconds when the record was created |
| `data.user.deletedAt` | integer \| null | yes | Epoch milliseconds when soft-delete occurred, or null if active |
| `data.user.email` | string | yes |  |
| `data.user.fullName` | string | yes |  |
| `data.user.hasAdminAccess` | boolean | yes | Whether the user can access the admin panel |
| `data.user.id` | string | yes |  |
| `data.user.isActive` | boolean | yes |  |
| `data.user.isDeleted` | boolean | yes | Soft-delete flag — false means the record is active |
| `data.user.isEmailVerified` | boolean | yes |  |
| `data.user.isSuperAdmin` | boolean | yes |  |
| `data.user.roles` | object[] | yes |  |
| `data.user.roles[].description` | string \| null | yes |  |
| `data.user.roles[].id` | string | yes |  |
| `data.user.roles[].name` | string | yes |  |
| `data.user.tokenVersion` | number | yes | Incremented on role/permission mutations; JWTs with a stale version are rejected |
| `data.user.twoFactorEnabled` | boolean | yes | Whether TOTP two-factor authentication is enabled; default `false` |
| `data.user.updatedAt` | integer | yes | Epoch milliseconds when the record was last updated |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 403 | — | SuperAdmin privileges required |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
POST /api/v1/auth/impersonate/01a1827f-435b-76be-82fd-63edb216f14b
X-Client-Type: admin
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `201 Created` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "Now impersonating user@example.com",
    "impersonating": true,
    "originalUserId": "01a1827f-433b-7236-8894-c37cafdb5f34",
    "user": {
      "createdAt": 1760242260000,
      "updatedAt": 1793190824363,
      "isDeleted": false,
      "deletedAt": null,
      "id": "01a1827f-435b-76be-82fd-63edb216f14b",
      "email": "user@example.com",
      "fullName": "Regular User",
      "isActive": true,
      "isSuperAdmin": false,
      "isEmailVerified": false,
      "twoFactorEnabled": false,
      "hasAdminAccess": false,
      "tokenVersion": 0,
      "roles": [
        {
          "id": "01a1827f-3e0a-715a-a7b4-c46bb0b36e4d",
          "name": "User",
          "description": "Customer app — own profile and own analytics (no admin panel)"
        }
      ]
    }
  },
  "meta": {
    "correlationId": "biR7MtxjBaGS-eAwou1uP",
    "timestamp": 1793190930393
  }
}
```

### POST /api/v1/auth/stop-impersonation

Stop impersonating and restore the original admin session

Needs the administrator's own refresh token (the app's refresh cookie; client type mobile: `{ refreshToken }` in the body). The restored access token is bound to that device session (`sid`).

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- Rate limit: 10 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `ImpersonationController_stopImpersonation` · [source](../../../apps/api/src/contexts/identity/presentation/http/impersonation.controller.ts)

**Response 201 Created** (`application/json`) — Impersonation ended — the admin token is restored as an httpOnly cookie

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
POST /api/v1/auth/stop-impersonation
X-Client-Type: admin
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `201 Created` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "Impersonation ended. Original session restored."
  },
  "meta": {
    "correlationId": "klhhy8Q1J30MSEkJTIxTO",
    "timestamp": 1793190930507
  }
}
```

## Support Access

### GET /api/v1/support-access

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **SuperAdmin only.**
- **Permission** `READ:USER`.
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `SupportAccessController_list` · [source](../../../apps/api/src/contexts/authorization/presentation/http/support-access.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `page` | query | integer | no | Page number (1-indexed) for offset pagination |
| `limit` | query | integer | no | Page size (default 20, max 100) |
| `cursor` | query | string | no | Opaque keyset cursor from the previous response's `meta.nextCursor`. Only valid with the default sort order. |
| `sort` | query | string | no | Comma-separated sort fields, `-` prefix = descending (max 3). Sortable: createdAt. Default: -createdAt |
| `filter` | query | object | no | Filters as `filter[field]=value` or `filter[field][operator]=value`. Filterable: status, tenantId |

**Response 200 OK** (`application/json`) — Support access grants, newest first

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data` | object[] | yes |  |
| `data[].approvedBy` | object \| null | yes |  |
| `data[].approvedBy.email` | string | yes |  |
| `data[].approvedBy.fullName` | string | yes |  |
| `data[].approvedBy.id` | string (uuid) | yes |  |
| `data[].createdAt` | integer | yes |  |
| `data[].expiresAt` | integer | yes |  |
| `data[].id` | string (uuid) | yes |  |
| `data[].mode` | "READ_ONLY" \| "WRITE_ELEVATED" | yes |  |
| `data[].reason` | string | yes |  |
| `data[].revokedAt` | integer \| null | yes |  |
| `data[].status` | "PENDING_APPROVAL" \| "PENDING_TENANT_APPROVAL" \| "ACTIVE" \| "EXPIRED" \| "REVOKED" \| "DENIED" | yes |  |
| `data[].supportUser` | object \| null | yes |  |
| `data[].supportUser.email` | string | yes |  |
| `data[].supportUser.fullName` | string | yes |  |
| `data[].supportUser.id` | string (uuid) | yes |  |
| `data[].tenant` | object | yes |  |
| `data[].tenant.displayName` | string | yes |  |
| `data[].tenant.id` | string (uuid) | yes |  |
| `data[].tenant.slug` | string | yes | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data[].tenantId` | string (uuid) | yes |  |
| `data[].ticketRef` | string \| null | yes |  |
| `meta.hasNext` | boolean | yes | Whether a next page exists |
| `meta.hasPrevious` | boolean | yes | Whether a previous page exists |
| `meta.limit` | integer | yes | Items per page; range 1–100 |
| `meta.nextCursor` | string \| null | yes | Opaque cursor for the next page, or null when there are no more rows |
| `meta.page` | integer | yes | Current page (1-indexed); min 1 |
| `meta.total` | integer | yes | Total rows matching the current filters |
| `meta.totalIsCapped` | boolean | no | True when `total` is a lower bound: counting stopped at the list's cap, so there are at least this many rows (page through with `nextCursor`). Absent or false: `total` is exact. |
| `meta.totalPages` | integer | yes | Total pages for the current filters and page size; min 1 |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.

### POST /api/v1/support-access/{grantId}/approve

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- Rate limit: 10 requests per 60 s per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `SupportAccessController_approve` · [source](../../../apps/api/src/contexts/authorization/presentation/http/support-access.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `grantId` | path | string (uuid) | yes |  |

**Response 201 Created** (`application/json`) — Support access grant approved

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes | Human-readable status message |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 403 | — | Caller is not an active owner of the grant's tenant |
| 409 | — | Grant is not pending approval (decided, revoked, expired, or self-requested) |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as brew.owner@kl-rewards.demo (merchant portal).

```http
POST /api/v1/support-access/01a18281-b5c7-70bb-9824-db0b9fc9dc8b/approve
X-Client-Type: merchant
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `201 Created` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "Support access approved"
  },
  "meta": {
    "correlationId": "bcMen8Qsx7VyP_icwkzk8",
    "timestamp": 1793190901228
  }
}
```

### POST /api/v1/support-access/{grantId}/revoke

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **SuperAdmin only.**
- **Policy** `DELETE:USER` — SuperAdmin can revoke support access.
- Rate limit: 10 requests per 60 s per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `SupportAccessController_revoke` · [source](../../../apps/api/src/contexts/authorization/presentation/http/support-access.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `grantId` | path | string (uuid) | yes |  |

**Response 201 Created** (`application/json`) — Support access grant revoked

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.message` | string | yes | Human-readable status message |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 409 | — | Grant is already revoked, expired, or denied |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
POST /api/v1/support-access/01a18281-b5c7-70bb-9824-db0b9fc9dc8b/revoke
X-Client-Type: admin
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
```

Response `201 Created` (application/json):

```json
{
  "success": true,
  "data": {
    "message": "Support access revoked"
  },
  "meta": {
    "correlationId": "x1EyK74ErESUF3cjXdO9r",
    "timestamp": 1793190901249
  }
}
```

### POST /api/v1/support-access/request

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **SuperAdmin only.**
- **Permission** `CREATE:USER`.
- **Policy** `CREATE:USER` — SuperAdmin can request support access.
- Rate limit: 10 requests per 60 s per signed-in principal (default limiter).
- Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).
- Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)
- Operation id `SupportAccessController_requestGrant` · [source](../../../apps/api/src/contexts/authorization/presentation/http/support-access.controller.ts)

**Request body** (`application/json`, required)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `durationMinutes` | integer | no | range 15–480; default `60` |
| `mode` | "READ_ONLY" \| "WRITE_ELEVATED" | no | default `"READ_ONLY"` |
| `reason` | string | yes | length 10–2000 |
| `tenantId` | string (uuid) | yes |  |
| `ticketRef` | string | no | at most 120 characters |

**Response 201 Created** (`application/json`) — Support access grant requested

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data.createdAt` | integer | yes |  |
| `data.expiresAt` | integer | yes |  |
| `data.id` | string (uuid) | yes |  |
| `data.mode` | "READ_ONLY" \| "WRITE_ELEVATED" | yes |  |
| `data.status` | "PENDING_APPROVAL" \| "PENDING_TENANT_APPROVAL" \| "ACTIVE" \| "EXPIRED" \| "REVOKED" \| "DENIED" | yes |  |
| `data.tenantId` | string (uuid) | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

**Example** — called as superadmin@example.com (admin panel).

```http
POST /api/v1/support-access/request
X-Client-Type: admin
X-Mutation-Intent: same-origin
Cookie: <session cookies from POST /api/v1/auth/login>
Content-Type: application/json

{
  "tenantId": "019b76da-a800-7a94-a198-23ad1b4cfdd9",
  "reason": "Investigate a missing POS checkout",
  "ticketRef": "SUP-1042",
  "mode": "READ_ONLY",
  "durationMinutes": 60
}
```

Response `201 Created` (application/json):

```json
{
  "success": true,
  "data": {
    "id": "01a18281-b5c7-70bb-9824-db0b9fc9dc8b",
    "tenantId": "019b76da-a800-7a94-a198-23ad1b4cfdd9",
    "mode": "READ_ONLY",
    "status": "PENDING_TENANT_APPROVAL",
    "expiresAt": 1793194501191,
    "createdAt": 1793190901187
  },
  "meta": {
    "correlationId": "hnnwvrjdHi7yZw84Fx1bD",
    "timestamp": 1793190901196
  }
}
```

### GET /api/v1/tenants/{tenantSlug}/support-access

- **Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.
- **Tenant member** — the caller's membership role and store scope are checked per call (merchant capabilities, see [authorization overview](../authorization/overview.md)).
- Content type: no request body; returns `application/json` (errors are always `application/json`)
- Operation id `TenantSupportAccessController_list` · [source](../../../apps/api/src/contexts/authorization/presentation/http/support-access.controller.ts)

**Parameters**

| Name | In | Type | Required | Notes |
| --- | --- | --- | --- | --- |
| `tenantSlug` | path | string \| string (uuid) | yes |  |

**Response 200 OK** (`application/json`) — The tenant's support access grants, newest first

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `data` | object[] | yes |  |
| `data[].approvedBy` | object \| null | yes |  |
| `data[].approvedBy.email` | string | yes |  |
| `data[].approvedBy.fullName` | string | yes |  |
| `data[].approvedBy.id` | string (uuid) | yes |  |
| `data[].createdAt` | integer | yes |  |
| `data[].expiresAt` | integer | yes |  |
| `data[].id` | string (uuid) | yes |  |
| `data[].mode` | "READ_ONLY" \| "WRITE_ELEVATED" | yes |  |
| `data[].reason` | string | yes |  |
| `data[].revokedAt` | integer \| null | yes |  |
| `data[].status` | "PENDING_APPROVAL" \| "PENDING_TENANT_APPROVAL" \| "ACTIVE" \| "EXPIRED" \| "REVOKED" \| "DENIED" | yes |  |
| `data[].supportUser` | object \| null | yes |  |
| `data[].supportUser.email` | string | yes |  |
| `data[].supportUser.fullName` | string | yes |  |
| `data[].supportUser.id` | string (uuid) | yes |  |
| `data[].tenant` | object | yes |  |
| `data[].tenant.displayName` | string | yes |  |
| `data[].tenant.id` | string (uuid) | yes |  |
| `data[].tenant.slug` | string | yes | length 2–64; pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `data[].tenantId` | string (uuid) | yes |  |
| `data[].ticketRef` | string \| null | yes |  |

**Errors** (standard envelope, branch on `error.code`)

| Status | Code | When |
| --- | --- | --- |
| 404 | — | No such tenant, or the caller is not its active owner |
| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |
| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |
| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |

> [!WARNING]
> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.
