import { describe, expect, it } from "vitest";

import * as kit from "../index";

describe("the package entry", () => {
	it("exposes the ledger, the Postgres locks, the request helpers, the errors and the header names", () => {
		expect(kit.IdempotencyLedger).toBeTypeOf("function");
		expect(kit.PostgresIdempotencyKeyLocks).toBeTypeOf("function");
		expect(kit.buildIdempotencyScope).toBeTypeOf("function");
		expect(kit.IdempotencyKeyReusedError).toBeTypeOf("function");
		expect(kit.IDEMPOTENCY_KEY_HEADER).toBe("Idempotency-Key");
	});
});
