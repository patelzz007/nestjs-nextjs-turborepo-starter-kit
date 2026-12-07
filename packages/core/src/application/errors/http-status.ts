import { ApiErrorCodes, type StandardApiErrorCode } from "../../contracts/api-error";

/** The HTTP error statuses the kit names, each typed as its own literal so a lookup keeps it. */
export interface HttpErrorStatusTable {
	readonly badRequest: 400;
	readonly unauthorized: 401;
	readonly forbidden: 403;
	readonly notFound: 404;
	readonly conflict: 409;
	readonly payloadTooLarge: 413;
	readonly unsupportedMediaType: 415;
	readonly unprocessableEntity: 422;
	/** 426 Upgrade Required (RFC 9110 §15.5.22): a mobile app older than the minimum supported version (ADR 033). */
	readonly upgradeRequired: 426;
	readonly tooManyRequests: 429;
	readonly internalServerError: 500;
	readonly badGateway: 502;
	readonly serviceUnavailable: 503;
	readonly gatewayTimeout: 504;
}

/** The HTTP error statuses by name (RFC 9110). Framework-free: NestJS's `HttpStatus` enum has the same numbers. */
export const HTTP_ERROR_STATUS: HttpErrorStatusTable = {
	badRequest: 400,
	unauthorized: 401,
	forbidden: 403,
	notFound: 404,
	conflict: 409,
	payloadTooLarge: 413,
	unsupportedMediaType: 415,
	unprocessableEntity: 422,
	upgradeRequired: 426,
	tooManyRequests: 429,
	internalServerError: 500,
	badGateway: 502,
	serviceUnavailable: 503,
	gatewayTimeout: 504,
};

/**
 * 426 Upgrade Required (RFC 9110 §15.5.22), which NestJS's `HttpStatus` enum omits.
 * The API answers it only to a mobile app older than `MOBILE_MIN_SUPPORTED_VERSION` (ADR 033).
 */
export const HTTP_STATUS_UPGRADE_REQUIRED: HttpErrorStatusTable["upgradeRequired"] = HTTP_ERROR_STATUS.upgradeRequired;

/** Every HTTP status an `AppError` can carry: a number in the 4xx or 5xx range (NestJS's `HttpStatus` values fit). */
export type AppErrorHttpStatus = number;

/** HTTP status → generic code, for exceptions that carry a status but no domain code. */
const STATUS_TO_CODE: ReadonlyMap<number, StandardApiErrorCode> = new Map<number, StandardApiErrorCode>([
	[HTTP_ERROR_STATUS.badRequest, ApiErrorCodes.BAD_REQUEST],
	[HTTP_ERROR_STATUS.unauthorized, ApiErrorCodes.UNAUTHORIZED],
	[HTTP_ERROR_STATUS.forbidden, ApiErrorCodes.FORBIDDEN],
	[HTTP_ERROR_STATUS.notFound, ApiErrorCodes.NOT_FOUND],
	[HTTP_ERROR_STATUS.conflict, ApiErrorCodes.CONFLICT],
	[HTTP_ERROR_STATUS.payloadTooLarge, ApiErrorCodes.PAYLOAD_TOO_LARGE],
	[HTTP_ERROR_STATUS.unsupportedMediaType, ApiErrorCodes.UNSUPPORTED_MEDIA_TYPE],
	[HTTP_ERROR_STATUS.unprocessableEntity, ApiErrorCodes.UNPROCESSABLE_ENTITY],
	[HTTP_ERROR_STATUS.upgradeRequired, ApiErrorCodes.APP_VERSION_UNSUPPORTED],
	[HTTP_ERROR_STATUS.tooManyRequests, ApiErrorCodes.RATE_LIMITED],
	[HTTP_ERROR_STATUS.internalServerError, ApiErrorCodes.INTERNAL_ERROR],
	[HTTP_ERROR_STATUS.badGateway, ApiErrorCodes.EXTERNAL_SERVICE_ERROR],
	[HTTP_ERROR_STATUS.serviceUnavailable, ApiErrorCodes.SERVICE_UNAVAILABLE],
	[HTTP_ERROR_STATUS.gatewayTimeout, ApiErrorCodes.GATEWAY_TIMEOUT],
]);

/** Lowest HTTP status that counts as a server-side failure. */
export const HTTP_SERVER_ERROR_MIN_STATUS: number = HTTP_ERROR_STATUS.internalServerError;

/** Lowest HTTP status that counts as an error at all. */
export const HTTP_CLIENT_ERROR_MIN_STATUS: number = HTTP_ERROR_STATUS.badRequest;

/**
 * Map any error status to its generic code (unknown 4xx → BAD_REQUEST, unknown 5xx → INTERNAL_ERROR).
 *
 * **How to use:** `code: standardCodeForStatus(exception.getStatus())`.
 * **Where to use:** the global exception filter, for framework exceptions without a code.
 * **Design:** pure lookup with a total fallback.
 */
export function standardCodeForStatus(httpStatus: number): StandardApiErrorCode {
	const known: StandardApiErrorCode | undefined = STATUS_TO_CODE.get(httpStatus);
	if (known !== undefined) {
		return known;
	}
	return httpStatus >= HTTP_SERVER_ERROR_MIN_STATUS ? ApiErrorCodes.INTERNAL_ERROR : ApiErrorCodes.BAD_REQUEST;
}

/**
 * True for 5xx statuses.
 *
 * **How to use:** `if (isServerErrorStatus(status)) logger.error(…) else logger.warn(…)`.
 * **Where to use:** choosing a log level or a retry policy from a status.
 * **Design:** pure predicate.
 */
export function isServerErrorStatus(httpStatus: number): boolean {
	return httpStatus >= HTTP_SERVER_ERROR_MIN_STATUS;
}
