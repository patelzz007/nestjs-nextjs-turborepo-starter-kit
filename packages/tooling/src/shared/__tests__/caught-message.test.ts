import { describe, expect, it } from "vitest";

import { CaughtErrorSchema, caughtMessage } from "../caught-message.ts";

describe("caughtMessage", () => {
	it("gives an Error's message, and any other thrown value as text", () => {
		const error = new Error("disk full");
		const thrown = "plain words";

		expect(caughtMessage(CaughtErrorSchema.safeParse(error), String(error))).toBe("disk full");
		expect(caughtMessage(CaughtErrorSchema.safeParse(thrown), thrown)).toBe("plain words");
	});
});
