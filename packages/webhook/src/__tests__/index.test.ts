import { describe, expect, it } from "vitest";

import {
	RECEIVED_WEBHOOK_POLICIES,
	WEBHOOK_DELIVERY_POLICIES,
	WEBHOOK_ENDPOINT_POLICIES,
	WEBHOOK_EVENT_POLICIES,
	WEBHOOK_PERMISSION_ACTIONS,
	WEBHOOK_PERMISSION_RESOURCE,
} from "../index";

describe("the security the webhook tables travel with", () => {
	it("checks the webhook permission on the row's tenant for every member policy", () => {
		const memberPolicies = [...WEBHOOK_ENDPOINT_POLICIES, ...WEBHOOK_DELIVERY_POLICIES].filter((policy) => policy.rule !== "system");

		expect(memberPolicies.length).toBeGreaterThan(0);
		for (const policy of memberPolicies) {
			expect(policy).toMatchObject({ resource: WEBHOOK_PERMISSION_RESOURCE, column: "tenantId" });
		}
		expect(WEBHOOK_PERMISSION_ACTIONS).toStrictEqual(["READ", "CREATE", "UPDATE", "DELETE"]);
	});

	it("lets any producer append an event and nothing else, and keeps the received log to system operations", () => {
		expect(WEBHOOK_EVENT_POLICIES.map((policy) => policy.rule)).toStrictEqual(["system", "webhookEventAppend"]);
		expect(RECEIVED_WEBHOOK_POLICIES).toStrictEqual([{ name: "received_webhook_bypass", rule: "system" }]);
	});
});
