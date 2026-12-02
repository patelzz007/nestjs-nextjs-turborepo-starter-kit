import { describe, expect, it } from "vitest";
import { z } from "zod";

import { firstIssueMessage, firstIssueMessageWithField } from "../validation-issue";

describe("firstIssueMessage", () => {
	it("is the first issue's message of a failed parse", () => {
		const failed = z.object({ email: z.email("Enter a valid email"), name: z.string().min(1, "Enter a name") }).safeParse({ email: "x", name: "" });

		expect(failed.success).toBe(false);
		expect(failed.error === undefined ? null : firstIssueMessage(failed.error, "Check the form")).toBe("Enter a valid email");
	});

	it("is the fallback for an error without issues", () => {
		expect(firstIssueMessage(new z.ZodError([]), "Check the form")).toBe("Check the form");
	});
});

describe("firstIssueMessageWithField", () => {
	const FORM = z.object({ limits: z.object({ burst: z.number().min(1, "Too small") }) }).strict();

	it("names the nested field the first issue is about", () => {
		const failed = FORM.safeParse({ limits: { burst: 0 } });
		expect(failed.error === undefined ? null : firstIssueMessageWithField(failed.error, "Check the form")).toBe("limits.burst: Too small");
	});

	it("names no field for an issue about the whole value", () => {
		const failed = FORM.safeParse({ limits: { burst: 1 }, extra: true });
		expect(failed.error === undefined ? null : firstIssueMessageWithField(failed.error, "Check the form")).toMatch(/^Unrecognized key/u);
	});

	it("names a symbol key without throwing", () => {
		const key = Symbol("slot");
		const error = new z.ZodError([{ code: "custom", path: [key, "value"], message: "Bad", input: null }]);
		expect(firstIssueMessageWithField(error, "Check the form")).toBe("Symbol(slot).value: Bad");
	});

	it("is the fallback for an error without issues", () => {
		expect(firstIssueMessageWithField(new z.ZodError([]), "Check the form")).toBe("Check the form");
	});
});
