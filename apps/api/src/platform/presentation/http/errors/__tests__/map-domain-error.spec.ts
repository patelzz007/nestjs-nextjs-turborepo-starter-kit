import { describe, expect, it } from "vitest";

import { DomainError as KitDomainError, STANDARD_ERROR_MESSAGES, type DomainErrorDetails } from "@kit/core";
import { WebhookEndpointLimitReachedError } from "@kit/webhook";
import { DomainError } from "../../../../domain/errors/domain-error";
import { DOMAIN_ERRORS, mapCaughtError } from "../map-domain-error";

/** A 5xx domain error whose message and details describe internals. */
class CorruptStateProbe extends DomainError {
	public readonly code = "CORRUPT_AGGREGATE_STATE";

	public constructor() {
		super("reward 42 has status=ACTIVE but reserved_quantity=-3 in row 0x7f", { table: "rewards", column: "reserved_quantity" });
	}
}

/** A 4xx domain error: its message and details are written for the client. */
class TakenProbe extends DomainError {
	public readonly code = "EMAIL_TAKEN";

	public constructor() {
		super("This email is already registered.", { field: "email" });
	}
}

/** A 4xx domain error raised with the given details. */
class DetailedProbe extends DomainError {
	public readonly code = "EMAIL_TAKEN";

	public constructor(details: DomainErrorDetails) {
		super("This email is already registered.", details);
	}
}

/** A kit package's domain error whose code is not on this product's list. */
class UnlistedKitError extends KitDomainError {
	public readonly code = "NOT_A_PRODUCT_CODE";

	public constructor() {
		super("Something a package named its own way.");
	}
}

describe("mapCaughtError details", () => {
	it("sends no details for an error raised without any", () => {
		expect(mapCaughtError(new DetailedProbe({}), { exposeInternalErrors: false }).details).toBeUndefined();
	});

	it("drops details that are not valid JSON (a non-finite number) rather than sending a broken envelope", () => {
		expect(mapCaughtError(new DetailedProbe({ ratio: Number.POSITIVE_INFINITY }), { exposeInternalErrors: false }).details).toBeUndefined();
	});
});

describe("mapCaughtError", () => {
	it("redacts a 5xx domain error's message and details outside development, keeping its code", () => {
		expect(mapCaughtError(new CorruptStateProbe(), { exposeInternalErrors: false })).toEqual({
			httpStatus: 500,
			code: "CORRUPT_AGGREGATE_STATE",
			message: STANDARD_ERROR_MESSAGES.INTERNAL_ERROR,
			details: undefined,
		});
	});

	it("shows a 5xx domain error's message and details in development", () => {
		const mapped = mapCaughtError(new CorruptStateProbe(), { exposeInternalErrors: true });

		expect(mapped.message).toContain("reserved_quantity");
		expect(mapped.details).toEqual({ table: "rewards", column: "reserved_quantity" });
	});

	it("always passes a 4xx domain error's message and details through", () => {
		expect(mapCaughtError(new TakenProbe(), { exposeInternalErrors: false })).toEqual({
			httpStatus: 409,
			code: "EMAIL_TAKEN",
			message: "This email is already registered.",
			details: { field: "email" },
		});
	});

	it("answers a kit package's domain error by its code, like the product's own", () => {
		expect(mapCaughtError(new WebhookEndpointLimitReachedError(10), { exposeInternalErrors: false })).toMatchObject({
			httpStatus: 409,
			code: "CONFLICT",
			details: { limit: 10, reason: "WEBHOOK_ENDPOINT_LIMIT_REACHED" },
		});
	});

	it("answers a domain error with a code off the product's list, and anything else, as an unexpected error", () => {
		expect(DOMAIN_ERRORS.known(new UnlistedKitError())).toBeNull();
		expect(DOMAIN_ERRORS.known(new Error("boom"))).toBeNull();
		expect(mapCaughtError(new UnlistedKitError(), { exposeInternalErrors: false })).toMatchObject({ httpStatus: 500, code: "INTERNAL_ERROR" });
	});
});
