import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import { describe, expect, it } from "vitest";

import { accessToken, createHttpContext, testRequest } from "../../../../../../../e2e/support/http-execution-context";
import { attributesFromBody, fromParam, readRouteParam, self } from "../permission-target";

describe("readRouteParam / fromParam", () => {
	it("reads a named route param", () => {
		const context = createHttpContext(testRequest({ params: { rewardId: "reward-1" } }));

		expect(readRouteParam(context, "rewardId")).toBe("reward-1");
		expect(fromParam("rewardId")(context)).toBe("reward-1");
	});

	it("resolves nothing for a missing or empty param", () => {
		const context = createHttpContext(testRequest({ params: { rewardId: "" } }));

		expect(readRouteParam(context, "rewardId")).toBeNull();
		expect(readRouteParam(context, "tenantId")).toBeNull();
	});

	it("resolves nothing when the request carries no params record", () => {
		expect(readRouteParam(new ExecutionContextHost([{ params: null }]), "rewardId")).toBeNull();
	});
});

describe("self", () => {
	it("resolves the signed-in caller's own id, and nothing for an anonymous request", () => {
		expect(self()(createHttpContext(testRequest({ user: accessToken({ id: "user-9" }) })))).toBe("user-9");
		expect(self()(createHttpContext(testRequest()))).toBeNull();
	});
});

describe("attributesFromBody", () => {
	it("keeps only the named fields that are policy-safe values", () => {
		const context = new ExecutionContextHost([{ body: { category: "cafe", quantity: 3, owner: { id: "user-1" }, secret: "kept out" } }]);

		expect(attributesFromBody(["category", "quantity", "owner", "absent"])(context)).toEqual({ category: "cafe", quantity: 3 });
	});

	it("reads nothing from a request without a body", () => {
		expect(attributesFromBody(["category"])(createHttpContext(testRequest()))).toEqual({});
	});
});
