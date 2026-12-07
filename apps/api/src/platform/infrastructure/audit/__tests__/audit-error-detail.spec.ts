import { describe, expect, it } from "vitest";

import { auditErrorDetail, NON_ERROR_THROWN } from "../audit-error-detail";

// The detail itself is @kit/audit's (tested there); this covers the API's reader for provider rejections.

describe("auditErrorDetail (API binding)", () => {
	it("reads a Resend-like rejection's own message, masking addresses in it", () => {
		expect(auditErrorDetail({ code: "validation_error", message: "Invalid to: jane@example.com" }, { withStack: false, workingDirectory: "/srv/app" })).toEqual({
			type: NON_ERROR_THROWN,
			message: "Invalid to: j***@example.com",
			code: null,
			causes: [],
			stack: [],
		});
	});
});
