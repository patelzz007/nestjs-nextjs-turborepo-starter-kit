import { describe, expect, it } from "vitest";

import { decodedRequestPath, EVENT_STREAM_MEDIA_TYPE, SKIP_ENVELOPE, zodToOpenApi } from "../index";

describe("the package entry", () => {
	it("exposes the routing, event-stream, envelope and OpenAPI building blocks", () => {
		expect(decodedRequestPath("/v1/%64ocs?x=1")).toBe("/v1/docs");
		expect(EVENT_STREAM_MEDIA_TYPE).toBe("text/event-stream");
		expect(SKIP_ENVELOPE).toBe("SKIP_ENVELOPE");
		expect(zodToOpenApi).toBeTypeOf("function");
	});
});
