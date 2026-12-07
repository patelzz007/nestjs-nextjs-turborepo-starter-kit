import { scriptedHttpClient } from "@kit/effect/testing";
import { HibpBreachedPasswordCheck, HibpClient, rangeQueryOf, SkippedBreachedPasswordCheck } from "@kit/password";
import { Logger } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";

import { breachedPasswordCheckFor } from "../breached-password.adapters";

const PASSWORD = "P@ssw0rd";

describe("breachedPasswordCheckFor", () => {
	it("picks the adapter PASSWORD_BREACH_CHECK names", async () => {
		expect(breachedPasswordCheckFor("hibp")).toBeInstanceOf(HibpBreachedPasswordCheck);
		const off = breachedPasswordCheckFor("off");
		expect(off).toBeInstanceOf(SkippedBreachedPasswordCheck);
		await expect(off.check(PASSWORD)).resolves.toBe("skipped");
	});

	it("answers through @kit/password and logs why the check was unavailable", async () => {
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation((): void => undefined);
		const { suffix } = rangeQueryOf(PASSWORD);
		const script = scriptedHttpClient([
			{ kind: "response", status: 200, body: `${suffix}:52579` },
			{ kind: "response", status: 503, body: "" },
		]);
		const check = breachedPasswordCheckFor("hibp", new HibpClient({}, script.layer));
		await expect(check.check(PASSWORD)).resolves.toBe("breached");
		await expect(check.check(PASSWORD)).resolves.toBe("unavailable");
		expect(warn).toHaveBeenCalledWith({ event: "auth.password_breach_check.unavailable", reason: "HTTP 503" });
		warn.mockRestore();
	});
});
