import { describe, expect, it } from "vitest";

import { MAGIC_LINK_TOKEN_PARAM, magicLinkTokenFrom } from "../magic-link-token";

describe("magicLinkTokenFrom", () => {
	it("reads the one token, trimmed", () => {
		expect(magicLinkTokenFrom({ [MAGIC_LINK_TOKEN_PARAM]: " abc " })).toBe("abc");
	});

	it.each([{}, { token: "" }, { token: "   " }, { token: ["a", "b"] }])("has no token for %o", (params) => {
		expect(magicLinkTokenFrom(params)).toBeUndefined();
	});
});
