// @vitest-environment jsdom
// The access check trace (c-trace-19), rule by rule: the first allow or deny decides and the rules after it are
// listed as skipped; 2FA is only asked of a resource that needs it; a direct share allows before the role is read;
// an unknown member or resource falls back to the example's defaults. Each verdict draws its own glyph.
import { cleanup, render } from "@testing-library/react";
import type * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { evaluate, VerdictGlyph } from "../trace-19";

afterEach((): void => {
	cleanup();
});

function verdicts(memberId: string, resourceId: string): readonly string[] {
	return evaluate(memberId, resourceId).rules.map((rule) => `${rule.id}:${rule.verdict}`);
}

describe("the access check", () => {
	it("lets a billing admin into billing settings by role", () => {
		expect(verdicts("sam", "billing")).toEqual(["member:pass", "share:pass", "role:allow"]);
		expect(evaluate("sam", "billing").allowed).toBe(true);
	});

	it("stops at 2FA for a member who has it off, and skips the rules after", () => {
		expect(verdicts("sam", "keys")).toEqual(["member:pass", "mfa:deny", "share:skipped", "role:skipped"]);
		expect(evaluate("sam", "keys").allowed).toBe(false);
	});

	it("passes 2FA for a member who has it on, and lets an admin in by role", () => {
		expect(verdicts("priya", "keys")).toEqual(["member:pass", "mfa:pass", "share:pass", "role:allow"]);
	});

	it("allows a direct share before the role is read", () => {
		expect(verdicts("maria", "deck")).toEqual(["member:pass", "share:allow", "role:skipped"]);
		expect(evaluate("maria", "deck").rules.at(1)?.text).toBe("Shared with Maria directly");
	});

	it("denies a role the resource does not take, naming the roles it does", () => {
		expect(evaluate("maria", "billing").rules.at(-1)?.text).toBe("Needs Billing admin or Admin, not Viewer");
	});

	it("falls back to Maria and the billing settings for ids it does not know", () => {
		const evaluation = evaluate("nobody", "nothing");
		expect([evaluation.member.value, evaluation.resource.value]).toEqual(["maria", "billing"]);
	});
});

const VERDICTS: readonly React.ComponentProps<typeof VerdictGlyph>["verdict"][] = ["allow", "deny", "pass", "skipped"];

describe("the verdict glyphs", () => {
	it.each(VERDICTS)("draws a glyph for %s", (verdict) => {
		expect(render(<VerdictGlyph verdict={verdict} />).container.querySelector("svg")).not.toBeNull();
	});
});
