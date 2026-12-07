import { describe, expect, it } from "vitest";

import { allSeedAccounts, DEMO_CUSTOMERS, MERCHANT_ACCOUNTS, PLATFORM_ACCOUNTS, SEED_MERCHANTS } from "..";

describe("demo accounts", () => {
	it("lists every fixed login once, platform staff first", () => {
		const emails: string[] = allSeedAccounts().map((account) => account.email);

		expect(new Set(emails).size).toBe(emails.length);
		expect(emails).toHaveLength(Object.keys(PLATFORM_ACCOUNTS).length + Object.keys(DEMO_CUSTOMERS).length + Object.keys(MERCHANT_ACCOUNTS).length);
		expect(emails.slice(0, 1)).toEqual([PLATFORM_ACCOUNTS.superAdmin.email]);
	});

	it("keeps merchant staff on the two seed merchants' domains", () => {
		expect(Object.values(MERCHANT_ACCOUNTS).map((account) => account.email.split("@").pop())).toEqual([
			"kl-rewards.demo",
			"melaka-rewards.demo",
			"kl-rewards.demo",
			"kl-rewards.demo",
			"melaka-rewards.demo",
			"melaka-rewards.demo",
		]);
	});

	it("freezes every record so no caller can change a login at runtime", () => {
		expect(Object.isFrozen(PLATFORM_ACCOUNTS)).toBe(true);
		expect(Object.isFrozen(DEMO_CUSTOMERS)).toBe(true);
		expect(Object.isFrozen(MERCHANT_ACCOUNTS)).toBe(true);
		expect(Object.isFrozen(SEED_MERCHANTS)).toBe(true);
	});

	it("names the two fixed merchants by slug", () => {
		expect([SEED_MERCHANTS.kl.slug, SEED_MERCHANTS.mlk.slug]).toEqual(["brew-bean-kl", "jonker-street-kitchen"]);
	});
});
