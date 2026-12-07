import { AppError } from "@kit/core";
import { describe, expect, it } from "vitest";

import {
	IDEMPOTENCY_IN_PROGRESS_RETRY_AFTER_SECONDS,
	IdempotencyKeyRequiredError,
	IdempotencyKeyReusedError,
	IdempotencyPrincipalRequiredError,
	IdempotencyRequestInProgressError,
	IdempotencyResponseNotStorableError,
	IdempotencyUnsupportedContentTypeError,
} from "../errors";

describe("idempotency errors", () => {
	it.each([
		[new IdempotencyKeyRequiredError(), "IDEMPOTENCY_KEY_REQUIRED", 400],
		[new IdempotencyKeyReusedError(), "IDEMPOTENCY_KEY_REUSED", 409],
		[new IdempotencyRequestInProgressError(), "IDEMPOTENCY_REQUEST_IN_PROGRESS", 409],
		[new IdempotencyUnsupportedContentTypeError(), "UNSUPPORTED_MEDIA_TYPE", 415],
		[new IdempotencyPrincipalRequiredError(), "UNAUTHORIZED", 401],
	] satisfies [AppError, string, number][])("%s answers with its code and status", (error: AppError, code: string, status: number) => {
		expect(error.code).toBe(code);
		expect(error.httpStatus).toBe(status);
		expect(error.message).toContain("Idempotency-Key");
	});

	it("tells a client in progress when to retry", () => {
		expect(new IdempotencyRequestInProgressError().details).toStrictEqual({ retryAfterSeconds: IDEMPOTENCY_IN_PROGRESS_RETRY_AFTER_SECONDS });
	});

	it("names the internal not-storable error", () => {
		const error = new IdempotencyResponseNotStorableError();

		expect(error.name).toBe("IdempotencyResponseNotStorableError");
		expect(error).not.toBeInstanceOf(AppError);
	});
});
