import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { destinationHash } from "../destination-hash";

describe("destinationHash", () => {
	it("keys an address by the SHA-256 of its normalized form, never the address", () => {
		const key = destinationHash("Ada@Example.com");
		expect(key).toBe(createHash("sha256").update("ada@example.com").digest("hex"));
		expect(key).not.toContain("ada");
	});

	it("gives the same key however the address was typed", () => {
		expect(destinationHash("  ADA@example.COM ")).toBe(destinationHash("ada@example.com"));
		expect(destinationHash("+60123456789")).not.toBe(destinationHash("+60123456780"));
	});
});
