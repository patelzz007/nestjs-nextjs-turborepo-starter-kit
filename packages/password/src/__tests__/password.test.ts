import { createHash } from "node:crypto";

import { scriptedHttpClient } from "@kit/effect/testing";
import { describe, expect, it } from "vitest";

import { BcryptPasswordHasher, breachedIn, HIBP_BASE_URL, HibpBreachedPasswordCheck, HibpClient, rangeQueryOf, SkippedBreachedPasswordCheck } from "../index";

const PASSWORD = "correct horse battery staple";
const DIGEST = createHash("sha1").update(PASSWORD).digest("hex").toUpperCase();
const SUFFIX = DIGEST.slice(5);
const NOT_HERE = "0".repeat(35);

describe("BcryptPasswordHasher", () => {
	it("hashes with its cost, verifies the right password and refuses a wrong one", async () => {
		const hasher = new BcryptPasswordHasher(4);
		const stored = await hasher.hash(PASSWORD);
		expect(stored).toMatch(/^\$2b\$04\$/u);
		await expect(hasher.verify(PASSWORD, stored)).resolves.toBe(true);
		await expect(hasher.verify("wrong", stored)).resolves.toBe(false);
	});

	it("defaults to a cost of 12", async () => {
		expect(await new BcryptPasswordHasher().hash("x")).toMatch(/^\$2b\$12\$/u);
	});
});

describe("the breached-password check", () => {
	it("sends only the 5-character prefix, with padding asked for, and finds the suffix locally", async () => {
		const script = scriptedHttpClient([{ kind: "response", status: 200, body: `${NOT_HERE}:3\r\n${SUFFIX}:12\r\n` }]);
		await expect(new HibpBreachedPasswordCheck(new HibpClient({}, script.layer)).check(PASSWORD)).resolves.toBe("breached");
		const [sent] = script.requests;
		expect({ url: sent?.url, padding: sent?.headers["add-padding"] }).toStrictEqual({ url: `${HIBP_BASE_URL}/range/${DIGEST.slice(0, 5)}`, padding: "true" });
	});

	it("is clear when the suffix is absent or only a padding line", async () => {
		const script = scriptedHttpClient([
			{ kind: "response", status: 200, body: `${NOT_HERE}:3` },
			{ kind: "response", status: 200, body: `${SUFFIX}:0` },
		]);
		const check = new HibpBreachedPasswordCheck(new HibpClient({}, script.layer));
		await expect(check.check(PASSWORD)).resolves.toBe("clear");
		await expect(check.check(PASSWORD)).resolves.toBe("clear");
	});

	it("fails open as unavailable, reporting why", async () => {
		const reasons: string[] = [];
		const script = scriptedHttpClient([
			{ kind: "response", status: 503, body: "" },
			{ kind: "response", status: 403, body: "" },
			{ kind: "transport-failure", description: "ECONNRESET" },
		]);
		const check = new HibpBreachedPasswordCheck(new HibpClient({}, script.layer), (reason: string): void => {
			reasons.push(reason);
		});
		for (let attempt = 0; attempt < 3; attempt += 1) {
			await expect(check.check(PASSWORD)).resolves.toBe("unavailable");
		}
		expect(reasons).toStrictEqual(["HTTP 503", "HTTP 403", "VendorTransportError"]);
		await expect(new HibpBreachedPasswordCheck(new HibpClient({}, scriptedHttpClient([{ kind: "response", status: 500, body: "" }]).layer)).check(PASSWORD)).resolves.toBe(
			"unavailable",
		);
	});

	it("builds over Node's HTTP client by default (2.5 s, no retries)", async () => {
		const client = new HibpClient();
		expect(client.api).toBeDefined();
		await client.dispose();
	});

	it("can be switched off, and splits and reads ranges as pure functions", async () => {
		await expect(new SkippedBreachedPasswordCheck().check()).resolves.toBe("skipped");
		expect(rangeQueryOf(PASSWORD)).toStrictEqual({ prefix: DIGEST.slice(0, 5), suffix: SUFFIX });
		expect(breachedIn("garbage\nlines", SUFFIX)).toBe(false);
	});
});
