import { describe, expect, it } from "vitest";

import { AuthClientTypeSchema } from "../auth";
import { SessionSignInMethodSchema } from "../device-session";
import { SESSION_CLIENT_TYPE_LABELS, SESSION_SIGN_IN_METHOD_LABELS, SESSION_UNKNOWN_CLIENT_TYPE_LABEL } from "../session-labels";

describe("session labels (F-04: one table for web and mobile)", () => {
	it("labels every sign-in method, each differently", () => {
		const labels = SessionSignInMethodSchema.options.map((method) => SESSION_SIGN_IN_METHOD_LABELS[method]);
		expect(labels.every((label) => label.length > 0)).toBe(true);
		expect(new Set(labels).size).toBe(labels.length);
	});

	it("names the new-device check on every method that has it", () => {
		for (const method of SessionSignInMethodSchema.options) {
			expect(SESSION_SIGN_IN_METHOD_LABELS[method].endsWith("new-device code"), method).toBe(method.endsWith("NEW_DEVICE_CODE"));
		}
	});

	it("labels every client type, and has a distinct label for an unknown one", () => {
		const labels = AuthClientTypeSchema.options.map((clientType) => SESSION_CLIENT_TYPE_LABELS[clientType]);
		expect(new Set(labels).size).toBe(labels.length);
		expect(labels).not.toContain(SESSION_UNKNOWN_CLIENT_TYPE_LABEL);
	});

	it("cannot be changed at run time", () => {
		expect(Object.isFrozen(SESSION_SIGN_IN_METHOD_LABELS)).toBe(true);
		expect(Object.isFrozen(SESSION_CLIENT_TYPE_LABELS)).toBe(true);
	});
});
