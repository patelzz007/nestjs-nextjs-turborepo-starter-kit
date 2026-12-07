import type { StandardApiErrorCode } from "../../contracts/api-error";

/**
 * Client-safe default message for every standard error code. Used whenever a
 * more specific message is unavailable or unsafe to expose (e.g. a 5xx in
 * production, where the original message may carry provider/SQL detail).
 */
export const STANDARD_ERROR_MESSAGES: Readonly<Record<StandardApiErrorCode, string>> = {
	BAD_REQUEST: "The request is invalid.",
	VALIDATION_ERROR: "Validation failed.",
	UNAUTHORIZED: "Authentication is required.",
	FORBIDDEN: "You do not have permission to perform this action.",
	NOT_FOUND: "The requested resource was not found.",
	CONFLICT: "The request conflicts with the current state of the resource.",
	PAYLOAD_TOO_LARGE: "The request body is too large.",
	UNSUPPORTED_MEDIA_TYPE: "The request content type is not supported.",
	UNPROCESSABLE_ENTITY: "The request could not be processed.",
	RATE_LIMITED: "Too many requests. Please retry later.",
	IDEMPOTENCY_KEY_REQUIRED: "An Idempotency-Key header is required for this request.",
	IDEMPOTENCY_KEY_REUSED: "This Idempotency-Key was already used with a different request.",
	IDEMPOTENCY_REQUEST_IN_PROGRESS: "A request with this Idempotency-Key is still being processed. Retry shortly.",
	APP_VERSION_UNSUPPORTED: "This version of the app is no longer supported. Please update the app to continue.",
	INTERNAL_ERROR: "An unexpected error occurred.",
	EXTERNAL_SERVICE_ERROR: "An upstream service failed to respond correctly.",
	SERVICE_UNAVAILABLE: "The service is temporarily unavailable.",
	GATEWAY_TIMEOUT: "An upstream service timed out.",
};
