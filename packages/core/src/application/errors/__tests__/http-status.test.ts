import { describe, expect, it } from "vitest";

import { AppError, AppVersionUnsupportedError } from "../app-error";
import {
	HTTP_CLIENT_ERROR_MIN_STATUS,
	HTTP_ERROR_STATUS,
	HTTP_SERVER_ERROR_MIN_STATUS,
	HTTP_STATUS_UPGRADE_REQUIRED,
	isServerErrorStatus,
	standardCodeForStatus,
	type AppErrorHttpStatus,
} from "../http-status";

/** 418, a status no table names. */
const UNNAMED_CLIENT_STATUS = 418;

/** 505, a server status no table names. */
const UNNAMED_SERVER_STATUS = 505;

describe("HTTP status catalog", () => {
	it("maps every named status to its standard code, including 426", () => {
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.badRequest)).toBe("BAD_REQUEST");
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.unauthorized)).toBe("UNAUTHORIZED");
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.forbidden)).toBe("FORBIDDEN");
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.notFound)).toBe("NOT_FOUND");
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.conflict)).toBe("CONFLICT");
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.payloadTooLarge)).toBe("PAYLOAD_TOO_LARGE");
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.unsupportedMediaType)).toBe("UNSUPPORTED_MEDIA_TYPE");
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.unprocessableEntity)).toBe("UNPROCESSABLE_ENTITY");
		expect(standardCodeForStatus(HTTP_STATUS_UPGRADE_REQUIRED)).toBe("APP_VERSION_UNSUPPORTED");
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.tooManyRequests)).toBe("RATE_LIMITED");
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.internalServerError)).toBe("INTERNAL_ERROR");
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.badGateway)).toBe("EXTERNAL_SERVICE_ERROR");
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.serviceUnavailable)).toBe("SERVICE_UNAVAILABLE");
		expect(standardCodeForStatus(HTTP_ERROR_STATUS.gatewayTimeout)).toBe("GATEWAY_TIMEOUT");
	});

	it("falls back to BAD_REQUEST for an unknown 4xx and INTERNAL_ERROR for an unknown 5xx", () => {
		expect(standardCodeForStatus(UNNAMED_CLIENT_STATUS)).toBe("BAD_REQUEST");
		expect(standardCodeForStatus(UNNAMED_SERVER_STATUS)).toBe("INTERNAL_ERROR");
	});

	it("treats 5xx, and only 5xx, as server errors", () => {
		expect(isServerErrorStatus(HTTP_ERROR_STATUS.internalServerError)).toBe(true);
		expect(isServerErrorStatus(HTTP_ERROR_STATUS.tooManyRequests)).toBe(false);
		expect(HTTP_SERVER_ERROR_MIN_STATUS).toBe(HTTP_ERROR_STATUS.internalServerError);
		expect(HTTP_CLIENT_ERROR_MIN_STATUS).toBe(HTTP_ERROR_STATUS.badRequest);
	});

	it("types an AppError's status as a number, with 426 for an unsupported app version", () => {
		const statuses: AppErrorHttpStatus[] = [HTTP_ERROR_STATUS.conflict, HTTP_STATUS_UPGRADE_REQUIRED];
		const error = new AppError({ code: "CONFLICT", httpStatus: HTTP_ERROR_STATUS.conflict, message: "Conflict." });

		expect(statuses).toContain(error.httpStatus);
		expect(new AppVersionUnsupportedError().httpStatus).toBe(HTTP_STATUS_UPGRADE_REQUIRED);
	});
});
