import { AppError, AuthenticationError, ConflictError, HTTP_ERROR_STATUS, ValidationError } from "@kit/core";
import { ApiErrorCodes } from "@kit/core/contracts";

import { IDEMPOTENCY_KEY_HEADER } from "./contracts";

/** `Retry-After` hint (seconds) sent with 409 IDEMPOTENCY_REQUEST_IN_PROGRESS. */
export const IDEMPOTENCY_IN_PROGRESS_RETRY_AFTER_SECONDS = 1;

/**
 * 400 — the endpoint requires an idempotency key and the header is missing.
 *
 * **How to use:** `throw new IdempotencyKeyRequiredError()`.
 * **Where to use:** the idempotency interceptor, on a route that requires a key.
 * **Design:** typed `AppError` subclass (stable code for clients).
 */
export class IdempotencyKeyRequiredError extends ValidationError {
	/**
	 * Fixed code and message naming the header.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor() {
		super({ code: ApiErrorCodes.IDEMPOTENCY_KEY_REQUIRED, message: `An ${IDEMPOTENCY_KEY_HEADER} header is required for this request.` });
	}
}

/**
 * 409 — the key was already used with a different request (method, path, or body).
 *
 * **How to use:** `throw new IdempotencyKeyReusedError()`.
 * **Where to use:** the ledger, when a key's stored fingerprint differs.
 * **Design:** typed `AppError` subclass.
 */
export class IdempotencyKeyReusedError extends ConflictError {
	/**
	 * Fixed code and message.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor() {
		super({
			code: ApiErrorCodes.IDEMPOTENCY_KEY_REUSED,
			message: `This ${IDEMPOTENCY_KEY_HEADER} was already used with a different request. Generate a new key for a new request.`,
		});
	}
}

/**
 * 409 — an identical request with this key is still executing (concurrent duplicate, e.g. a double-click or an
 * aggressive client retry). Carries a `Retry-After` hint; retrying after the first request finishes replays its response.
 *
 * **How to use:** `throw new IdempotencyRequestInProgressError()`.
 * **Where to use:** the ledger, when the key lock or a live lease is held.
 * **Design:** typed `AppError` subclass with a retry hint.
 */
export class IdempotencyRequestInProgressError extends ConflictError {
	/**
	 * Fixed code, message and `retryAfterSeconds`.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor() {
		super({
			code: ApiErrorCodes.IDEMPOTENCY_REQUEST_IN_PROGRESS,
			message: `A request with this ${IDEMPOTENCY_KEY_HEADER} is still being processed. Retry shortly.`,
			details: { retryAfterSeconds: IDEMPOTENCY_IN_PROGRESS_RETRY_AFTER_SECONDS },
		});
	}
}

/**
 * 415 — an idempotency key was sent with a non-JSON body (multipart, form, raw bytes). The request fingerprint is
 * the canonical JSON of the body, so a body that cannot be canonicalized cannot be protected — rather than silently
 * fingerprinting every such body as "no body" (which would replay one upload's response for another), it is refused.
 *
 * **How to use:** `throw new IdempotencyUnsupportedContentTypeError()`.
 * **Where to use:** `readIdempotentRequestBody`.
 * **Design:** typed `AppError` (fail closed rather than fingerprint wrongly).
 */
export class IdempotencyUnsupportedContentTypeError extends AppError {
	/**
	 * Fixed code, 415 status and message.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor() {
		super({
			code: ApiErrorCodes.UNSUPPORTED_MEDIA_TYPE,
			httpStatus: HTTP_ERROR_STATUS.unsupportedMediaType,
			message: `${IDEMPOTENCY_KEY_HEADER} is supported only for requests with a JSON body (or no body).`,
		});
	}
}

/**
 * 401 — an idempotency key on a request with no authenticated principal.
 *
 * **How to use:** `throw new IdempotencyPrincipalRequiredError()`.
 * **Where to use:** `buildIdempotencyScope`.
 * **Design:** typed `AppError` subclass (no anonymous key namespace).
 */
export class IdempotencyPrincipalRequiredError extends AuthenticationError {
	/**
	 * Fixed message naming the header.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** default-filling constructor.
	 */
	public constructor() {
		super({ message: `${IDEMPOTENCY_KEY_HEADER} requires an authenticated request.` });
	}
}

/**
 * Internal — the response of an idempotent route has no JSON form, so it cannot be stored for replay (a programming
 * error on that route). Logged by the caller; never sent to a client.
 *
 * **How to use:** `logger.error(new IdempotencyResponseNotStorableError())`.
 * **Where to use:** the idempotency interceptor, when a response has no JSON form.
 * **Design:** named server-side error (never an `AppError`: it is not the client's fault).
 */
export class IdempotencyResponseNotStorableError extends Error {
	/**
	 * Fixed message naming the cause.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** plain `Error` subclass.
	 */
	public constructor() {
		super("@Idempotent() route returned a value with no JSON form; the response was not stored for replay.");
		this.name = "IdempotencyResponseNotStorableError";
	}
}
