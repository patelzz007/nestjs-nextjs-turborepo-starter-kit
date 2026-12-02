import type { EmailTemplateMeta } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { selectedEmailTemplateKey } from "../email-template-selection";

const RESET: EmailTemplateMeta = {
	key: "password-reset",
	label: "Password reset",
	description: "Sent when someone asks to reset their password",
	sampleTo: "jane@example.com",
	sampleSubject: "Reset your password",
};
const VERIFY: EmailTemplateMeta = { ...RESET, key: "verification", label: "Verification", sampleSubject: "Verify your email" };

describe("selectedEmailTemplateKey", () => {
	it("is the template the URL names", () => {
		expect(selectedEmailTemplateKey("verification", [RESET, VERIFY])).toBe("verification");
	});

	it("is otherwise the first template the API lists, in the API's order", () => {
		expect(selectedEmailTemplateKey(undefined, [RESET, VERIFY])).toBe("password-reset");
	});

	it("is none while the list is empty", () => {
		expect(selectedEmailTemplateKey(undefined, [])).toBeUndefined();
	});
});
