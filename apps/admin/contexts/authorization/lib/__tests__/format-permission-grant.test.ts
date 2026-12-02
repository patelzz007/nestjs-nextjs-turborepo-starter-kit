import { describe, expect, it } from "vitest";

import { formatPermissionGrantVia } from "../format-permission-grant";

describe("formatPermissionGrantVia", () => {
	it.each([
		["super_admin", "Super admin"],
		["direct", "Direct grant"],
		["role", "Role"],
	])("names a grant through %s", (via: string, label: string): void => {
		expect(formatPermissionGrantVia(via)).toBe(label);
	});

	it("shows a grant route it does not know as the API sent it", () => {
		expect(formatPermissionGrantVia("support_access")).toBe("support_access");
	});
});
