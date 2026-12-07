import { describe, expect, it } from "vitest";

import { IanaTimeZoneSchema, isIanaTimeZone } from "../index";

describe("IANA time zones", () => {
	it("accept a zone the runtime knows and refuse one it does not", () => {
		expect(isIanaTimeZone("Asia/Kuala_Lumpur")).toBe(true);
		expect(isIanaTimeZone("UTC")).toBe(true);
		expect(isIanaTimeZone("Mars/Olympus_Mons")).toBe(false);
	});

	it("bound the schema to a non-empty name of at most 64 characters", () => {
		expect(IanaTimeZoneSchema.safeParse("Asia/Kuala_Lumpur").success).toBe(true);
		expect(IanaTimeZoneSchema.safeParse("").success).toBe(false);
		expect(IanaTimeZoneSchema.safeParse("A".repeat(65)).success).toBe(false);
		expect(IanaTimeZoneSchema.safeParse("Mars/Olympus_Mons").success).toBe(false);
	});
});
