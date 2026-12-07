import { describe, expect, it } from "vitest";

import { RECEIVED_WEBHOOK_DELIVERY_ID_MAX_LENGTH, RECEIVED_WEBHOOK_HEADER_VALUE_MAX_LENGTH } from "../contracts/received";
import { DERIVED_DELIVERY_ID_SEPARATOR, deliveryIdOf, eventTypeOf } from "../inbound/inbound-webhook-profile";
import { keptHeaders, STANDARD_KEPT_WEBHOOK_HEADERS } from "../inbound/kept-headers";

const USER_AGENT = "user-agent";
const AUTHORIZATION = "authorization";
const WEBHOOK_ID = "webhook-id";

describe("keptHeaders", () => {
	it("keeps only the allowlisted headers, in the allowlist's order", () => {
		const kept = keptHeaders({ [AUTHORIZATION]: "Bearer secret", [WEBHOOK_ID]: "msg_1", [USER_AGENT]: "Svix" }, STANDARD_KEPT_WEBHOOK_HEADERS);

		expect(Object.keys(kept)).toStrictEqual([USER_AGENT, WEBHOOK_ID]);
	});

	it("cuts a value over its budget, ending it with a mark", () => {
		const kept = keptHeaders({ [USER_AGENT]: "x".repeat(RECEIVED_WEBHOOK_HEADER_VALUE_MAX_LENGTH + 1) }, STANDARD_KEPT_WEBHOOK_HEADERS);

		expect(kept[USER_AGENT]).toHaveLength(RECEIVED_WEBHOOK_HEADER_VALUE_MAX_LENGTH);
		expect(kept[USER_AGENT]?.endsWith("…")).toBe(true);
	});
});

describe("delivery identity", () => {
	it("joins the signed parts of a derived delivery id", () => {
		expect(deliveryIdOf(["bill-1", "paid"])).toBe(`bill-1${DERIVED_DELIVERY_ID_SEPARATOR}paid`);
		expect(deliveryIdOf(["bill-1", undefined])).toBeNull();
		expect(eventTypeOf(" paid ")).toBe("paid");
	});

	it("has no delivery id when the joined id would be too long to store, and no event name when it is blank", () => {
		expect(deliveryIdOf(["x".repeat(RECEIVED_WEBHOOK_DELIVERY_ID_MAX_LENGTH + 1)])).toBeNull();
		expect(eventTypeOf("   ")).toBeNull();
		expect(eventTypeOf(undefined)).toBeNull();
	});
});
