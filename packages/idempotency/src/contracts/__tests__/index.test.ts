import { describe, expect, it } from "vitest";

import { IDEMPOTENCY_KEY_HEADER, IDEMPOTENT_REPLAYED_HEADER } from "../index";

describe("the contracts", () => {
	it("name the request header of the IETF draft and the replay response header", () => {
		expect(IDEMPOTENCY_KEY_HEADER).toBe("Idempotency-Key");
		expect(IDEMPOTENT_REPLAYED_HEADER).toBe("Idempotent-Replayed");
	});
});
