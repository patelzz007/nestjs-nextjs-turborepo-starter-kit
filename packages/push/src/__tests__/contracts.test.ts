import { describe, expect, it } from "vitest";

import { PushPlatformSchema } from "../contracts";

describe("push contracts", () => {
	it("knows the two native platforms", () => {
		expect(PushPlatformSchema.options).toStrictEqual(["IOS", "ANDROID"]);
	});

	it("refuses any other platform", () => {
		expect(PushPlatformSchema.safeParse("WEB").success).toBe(false);
	});
});
