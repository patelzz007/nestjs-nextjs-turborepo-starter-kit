import { describe, expect, it } from "vitest";

import { DEFAULT_VENDOR_RETRY_ATTEMPTS, DEFAULT_VENDOR_RETRY_BASE_DELAY_MS, DEFAULT_VENDOR_TIMEOUT_MS, VendorCallOptionsSchema } from "../vendor-call-options";

describe("VendorCallOptionsSchema", () => {
	it("fills every default", () => {
		expect(VendorCallOptionsSchema.parse({})).toEqual({
			timeoutMs: DEFAULT_VENDOR_TIMEOUT_MS,
			retry: { attempts: DEFAULT_VENDOR_RETRY_ATTEMPTS, baseDelayMs: DEFAULT_VENDOR_RETRY_BASE_DELAY_MS },
		});
	});

	it("keeps overrides, filling the rest", () => {
		expect(VendorCallOptionsSchema.parse({ timeoutMs: 5000, retry: { attempts: 0 } })).toEqual({
			timeoutMs: 5000,
			retry: { attempts: 0, baseDelayMs: DEFAULT_VENDOR_RETRY_BASE_DELAY_MS },
		});
	});

	it.each([
		["a zero time limit", { timeoutMs: 0 }],
		["a fractional time limit", { timeoutMs: 1.5 }],
		["negative retries", { retry: { attempts: -1 } }],
		["a zero base delay", { retry: { baseDelayMs: 0 } }],
	])("refuses %s", (_what, input) => {
		expect(VendorCallOptionsSchema.safeParse(input).success).toBe(false);
	});
});
