import { z } from "zod";

import { ApiErrorCodeSchema, ApiErrorCodes, type ApiErrorCode, type ApiErrorDetails, type StandardApiErrorCode } from "../../contracts/api-error";
import { HTTP_ERROR_STATUS, type AppErrorHttpStatus } from "./http-status";
import { STANDARD_ERROR_MESSAGES } from "./standard-error-messages";

/** Highest HTTP status there is (the 5xx class ends at 599). */
const HTTP_STATUS_MAX = 599;

/** An error status: 4xx or 5xx. Anything else is a developer bug at the throw site. */
export const AppErrorHttpStatusSchema = z.int().min(HTTP_ERROR_STATUS.badRequest).max(HTTP_STATUS_MAX);

/** Everything needed to construct an {@link AppError} directly. */
export interface AppErrorOptions {
	/** Stable, machine-matchable code (`SCREAMING_SNAKE_CASE`). */
	readonly code: ApiErrorCode;
	/** HTTP status the global exception filter responds with. */
	readonly httpStatus: AppErrorHttpStatus;
	/** Client-safe, human-readable message. Never include secrets, SQL, or internal paths. */
	readonly message: string;
	/** Client-safe structured metadata (validation issues, retry hints, …). */
	readonly details?: ApiErrorDetails | undefined;
	/** Underlying error — logged server-side, never sent to the client. */
	readonly cause?: Error | undefined;
}

/** Optional overrides accepted by the concrete subclasses (each has sensible defaults). */
export interface AppErrorOverrides {
	readonly code?: ApiErrorCode;
	readonly message?: string;
	readonly details?: ApiErrorDetails;
	readonly cause?: Error;
}

/**
 * Base class for every expected, typed application failure.
 *
 * The global exception filter (`GlobalExceptionFilter`) turns an `AppError`
 * into the standard error envelope using exactly these fields, so the
 * `message` and `details` MUST be safe to show a client. Anything sensitive
 * belongs in `cause`, which is only ever logged server-side.
 *
 * Prefer a subclass (`NotFoundError`, `ConflictError`, …) — construct the
 * base directly only for a status that has no subclass yet.
 *
 * **How to use:** `throw new AppError({ code: "GONE", httpStatus: 410, message: "This link has expired." })`.
 * **Where to use:** application services, for a status no subclass covers.
 * **Design:** typed error hierarchy (client-safe fields separated from the logged `cause`).
 */
export class AppError extends Error {
	public readonly code: ApiErrorCode;
	public readonly httpStatus: AppErrorHttpStatus;
	public readonly details: ApiErrorDetails | undefined;

	/**
	 * Validates the code and status at the throw site, then sets the client-safe fields.
	 *
	 * **How to use:** see the class (subclasses pass their defaults).
	 * **Where to use:** see the class.
	 * **Design:** fail-fast constructor (a malformed code or status is a developer bug, caught at once).
	 */
	public constructor(options: AppErrorOptions) {
		super(options.message, options.cause === undefined ? undefined : { cause: options.cause });
		this.name = new.target.name;
		// Fail at the throw site (a developer bug) rather than emitting an
		// envelope clients cannot match on.
		this.code = ApiErrorCodeSchema.parse(options.code);
		this.httpStatus = AppErrorHttpStatusSchema.parse(options.httpStatus);
		this.details = options.details;
	}
}

/**
 * Builds the constructor options for a subclass from its defaults plus caller overrides.
 *
 * **Design:** private helper shared by every subclass (DRY).
 */
function withDefaults(defaultCode: StandardApiErrorCode, httpStatus: AppErrorHttpStatus, overrides: AppErrorOverrides): AppErrorOptions {
	const code: ApiErrorCode = overrides.code ?? defaultCode;
	return {
		code,
		httpStatus,
		message: overrides.message ?? STANDARD_ERROR_MESSAGES[defaultCode],
		details: overrides.details,
		cause: overrides.cause,
	};
}

/**
 * 400 — the request payload failed validation.
 *
 * **How to use:** `throw new ValidationError({ details: { field: "email" } })`.
 * **Where to use:** application-level checks the schema cannot express.
 * **Design:** `AppError` subclass with defaults (Liskov-safe).
 */
export class ValidationError extends AppError {
	/**
	 * Applies the 400 defaults under the caller's overrides.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor(overrides: AppErrorOverrides = {}) {
		super(withDefaults(ApiErrorCodes.VALIDATION_ERROR, HTTP_ERROR_STATUS.badRequest, overrides));
	}
}

/**
 * 401 — the caller is not authenticated (missing/invalid/expired credentials).
 *
 * **How to use:** `throw new AuthenticationError()`.
 * **Where to use:** authentication guards and token checks.
 * **Design:** `AppError` subclass with defaults.
 */
export class AuthenticationError extends AppError {
	/**
	 * Applies the 401 defaults under the caller's overrides.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor(overrides: AppErrorOverrides = {}) {
		super(withDefaults(ApiErrorCodes.UNAUTHORIZED, HTTP_ERROR_STATUS.unauthorized, overrides));
	}
}

/**
 * 403 — the caller is authenticated but not allowed to do this.
 *
 * **How to use:** `throw new AuthorizationError()`.
 * **Where to use:** authorization guards and policy checks.
 * **Design:** `AppError` subclass with defaults.
 */
export class AuthorizationError extends AppError {
	/**
	 * Applies the 403 defaults under the caller's overrides.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor(overrides: AppErrorOverrides = {}) {
		super(withDefaults(ApiErrorCodes.FORBIDDEN, HTTP_ERROR_STATUS.forbidden, overrides));
	}
}

/**
 * 404 — the resource does not exist (or is not visible to the caller).
 *
 * **How to use:** `throw new NotFoundError({ message: "Order not found." })`.
 * **Where to use:** lookups that found nothing (another tenant's row answers alike).
 * **Design:** `AppError` subclass with defaults.
 */
export class NotFoundError extends AppError {
	/**
	 * Applies the 404 defaults under the caller's overrides.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor(overrides: AppErrorOverrides = {}) {
		super(withDefaults(ApiErrorCodes.NOT_FOUND, HTTP_ERROR_STATUS.notFound, overrides));
	}
}

/**
 * 409 — the request conflicts with current state (duplicate, stale version, reused idempotency key).
 *
 * **How to use:** `throw new ConflictError({ message: "This email is already registered." })`.
 * **Where to use:** unique-constraint and optimistic-concurrency failures.
 * **Design:** `AppError` subclass with defaults.
 */
export class ConflictError extends AppError {
	/**
	 * Applies the 409 defaults under the caller's overrides.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor(overrides: AppErrorOverrides = {}) {
		super(withDefaults(ApiErrorCodes.CONFLICT, HTTP_ERROR_STATUS.conflict, overrides));
	}
}

/**
 * 429 — the caller exceeded a rate limit. Put `retryAfterSeconds` in `details` to emit `Retry-After`.
 *
 * **How to use:** `throw new RateLimitError({ details: { retryAfterSeconds: 30 } })`.
 * **Where to use:** rate-limit guards.
 * **Design:** `AppError` subclass with defaults.
 */
export class RateLimitError extends AppError {
	/**
	 * Applies the 429 defaults under the caller's overrides.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor(overrides: AppErrorOverrides = {}) {
		super(withDefaults(ApiErrorCodes.RATE_LIMITED, HTTP_ERROR_STATUS.tooManyRequests, overrides));
	}
}

/**
 * 502 — a third-party provider (email, payment, storage) failed or answered garbage.
 *
 * **How to use:** `throw new ExternalServiceError({ cause: error })`.
 * **Where to use:** provider adapters.
 * **Design:** `AppError` subclass with defaults (provider detail stays in `cause`).
 */
export class ExternalServiceError extends AppError {
	/**
	 * Applies the 502 defaults under the caller's overrides.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor(overrides: AppErrorOverrides = {}) {
		super(withDefaults(ApiErrorCodes.EXTERNAL_SERVICE_ERROR, HTTP_ERROR_STATUS.badGateway, overrides));
	}
}

/**
 * 503 — a required dependency (database, queue) is unavailable; the request may succeed on retry.
 *
 * **How to use:** `throw new DependencyUnavailableError({ cause: error })`.
 * **Where to use:** infrastructure adapters when a dependency is down.
 * **Design:** `AppError` subclass with defaults.
 */
export class DependencyUnavailableError extends AppError {
	/**
	 * Applies the 503 defaults under the caller's overrides.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor(overrides: AppErrorOverrides = {}) {
		super(withDefaults(ApiErrorCodes.SERVICE_UNAVAILABLE, HTTP_ERROR_STATUS.serviceUnavailable, overrides));
	}
}

/**
 * 426 — a mobile app older than the minimum supported version (ADR 033): its
 * `X-App-Version` is missing, malformed or below `MOBILE_MIN_SUPPORTED_VERSION`.
 * The app shows a blocking "please update" screen; it must not refresh or retry.
 *
 * **How to use:** `throw new AppVersionUnsupportedError()`.
 * **Where to use:** the app-version guard.
 * **Design:** `AppError` subclass with defaults.
 */
export class AppVersionUnsupportedError extends AppError {
	/**
	 * Applies the 426 defaults under the caller's overrides.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor(overrides: AppErrorOverrides = {}) {
		super(withDefaults(ApiErrorCodes.APP_VERSION_UNSUPPORTED, HTTP_ERROR_STATUS.upgradeRequired, overrides));
	}
}
