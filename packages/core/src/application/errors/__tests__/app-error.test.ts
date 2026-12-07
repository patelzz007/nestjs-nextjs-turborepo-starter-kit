import { describe, expect, it } from "vitest";

import {
	AppError,
	AuthenticationError,
	AuthorizationError,
	ConflictError,
	DependencyUnavailableError,
	ExternalServiceError,
	NotFoundError,
	RateLimitError,
	ValidationError,
} from "../app-error";
import { HTTP_ERROR_STATUS } from "../http-status";
import { STANDARD_ERROR_MESSAGES } from "../standard-error-messages";

/** 423 Locked, a status the kit's table doesn't name: an `AppError` takes any 4xx or 5xx. */
const HTTP_LOCKED = 423;

/** Statuses that are not errors (a success, a redirect) or not HTTP statuses at all. */
const NOT_ERROR_STATUSES: readonly number[] = [200, 302, 600, 404.5];

describe("AppError", () => {
	it("carries code, status, message, details and cause", () => {
		const cause = new Error("db exploded");
		const error = new AppError({ code: "ORDER_LOCKED", httpStatus: HTTP_LOCKED, message: "Order is locked", details: { orderId: "o-1" }, cause });

		expect(error).toBeInstanceOf(Error);
		expect(error.name).toBe("AppError");
		expect(error.code).toBe("ORDER_LOCKED");
		expect(error.httpStatus).toBe(HTTP_LOCKED);
		expect(error.message).toBe("Order is locked");
		expect(error.details).toEqual({ orderId: "o-1" });
		expect(error.cause).toBe(cause);
	});

	it("rejects a code that is not SCREAMING_SNAKE_CASE at the throw site", () => {
		expect(() => new AppError({ code: "not a code", httpStatus: HTTP_ERROR_STATUS.badRequest, message: "x" })).toThrow();
	});

	it.each(NOT_ERROR_STATUSES)("rejects status %s at the throw site: only a 4xx or 5xx integer is an error", (httpStatus: number) => {
		expect(() => new AppError({ code: "X", httpStatus, message: "x" })).toThrow();
	});

	it("leaves details and cause undefined when not given", () => {
		const error = new AppError({ code: "X", httpStatus: HTTP_ERROR_STATUS.badRequest, message: "x" });

		expect(error.details).toBeUndefined();
		expect(error.cause).toBeUndefined();
	});
});

describe("AppError subclasses", () => {
	it.each([
		[new ValidationError(), "VALIDATION_ERROR", HTTP_ERROR_STATUS.badRequest, "ValidationError"],
		[new AuthenticationError(), "UNAUTHORIZED", HTTP_ERROR_STATUS.unauthorized, "AuthenticationError"],
		[new AuthorizationError(), "FORBIDDEN", HTTP_ERROR_STATUS.forbidden, "AuthorizationError"],
		[new NotFoundError(), "NOT_FOUND", HTTP_ERROR_STATUS.notFound, "NotFoundError"],
		[new ConflictError(), "CONFLICT", HTTP_ERROR_STATUS.conflict, "ConflictError"],
		[new RateLimitError(), "RATE_LIMITED", HTTP_ERROR_STATUS.tooManyRequests, "RateLimitError"],
		[new ExternalServiceError(), "EXTERNAL_SERVICE_ERROR", HTTP_ERROR_STATUS.badGateway, "ExternalServiceError"],
		[new DependencyUnavailableError(), "SERVICE_UNAVAILABLE", HTTP_ERROR_STATUS.serviceUnavailable, "DependencyUnavailableError"],
	])("%s defaults to its code, status and the standard message", (error: AppError, code: string, status: number, name: string) => {
		expect(error).toBeInstanceOf(AppError);
		expect(error.code).toBe(code);
		expect(error.httpStatus).toBe(status);
		expect(error.name).toBe(name);
		expect(error.message.length).toBeGreaterThan(0);
	});

	it("uses the standard message for the default code", () => {
		expect(new NotFoundError().message).toBe(STANDARD_ERROR_MESSAGES.NOT_FOUND);
	});

	it("accepts a domain code, message, details and cause override", () => {
		const cause = new Error("inner");
		const error = new ConflictError({ code: "EMAIL_TAKEN", message: "Email already in use", details: { field: "email" }, cause });

		expect(error.code).toBe("EMAIL_TAKEN");
		expect(error.httpStatus).toBe(HTTP_ERROR_STATUS.conflict);
		expect(error.message).toBe("Email already in use");
		expect(error.details).toEqual({ field: "email" });
		expect(error.cause).toBe(cause);
	});
});
