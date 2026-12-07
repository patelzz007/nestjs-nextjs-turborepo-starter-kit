import { describe, expect, it } from "vitest";

import * as kit from "../index";
import * as testing from "../testing/index";

describe("@kit/effect entry points", () => {
	it("export the façade runtime, the call helpers, the errors and the HTTP layer", () => {
		expect(Object.keys(kit).sort()).toEqual(
			[
				"DEFAULT_VENDOR_RETRY_ATTEMPTS",
				"DEFAULT_VENDOR_RETRY_BASE_DELAY_MS",
				"DEFAULT_VENDOR_TIMEOUT_MS",
				"FacadeDefect",
				"FacadeRuntime",
				"MAX_REASON_LENGTH",
				"VENDOR_CALL_FAILURE_CODES",
				"VendorApi",
				"VendorCallFailure",
				"VendorCallOptionsSchema",
				"VendorFacade",
				"VendorRateLimitedError",
				"VendorRejectedError",
				"VendorResponseInvalidError",
				"VendorRetryOptionsSchema",
				"VendorServerError",
				"VendorTimeoutError",
				"VendorTransportError",
				"errorForStatus",
				"fetchLikeHttpClient",
				"forVendor",
				"isRetryableVendorError",
				"retryAfterMs",
				"sendJson",
				"sendText",
				"sendWithoutBody",
				"toVendorCallFailure",
				"vendorHttpClientLayer",
				"withJsonBody",
				"withQuery",
				"withVendorPolicy",
			].sort(),
		);
	});

	it("export the scripted HTTP client from ./testing", () => {
		expect(Object.keys(testing).sort()).toEqual(["jsonAnswer", "scriptedHttpClient"]);
	});
});
