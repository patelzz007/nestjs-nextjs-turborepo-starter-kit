import { describe, expect, it } from "vitest";

import { ChannelPreferences, PLATFORM_PREFERENCE_KEY, type ChannelPolicy, type StoredChannelPreference } from "../channel-preferences";

type Category = "SECURITY" | "ACCOUNT" | "MARKETING";
type Channel = "IN_APP" | "EMAIL" | "PUSH";
type Preference = StoredChannelPreference<Category, Channel>;

const TENANT = "0193f2c4-0000-7000-8000-0000000000c1";

/** A product's rules: security is locked to in-app + email, marketing starts off, push interrupts. */
const POLICY: ChannelPolicy<Category, Channel> = {
	mandatoryChannels: (category: Category): readonly Channel[] => (category === "SECURITY" ? ["IN_APP", "EMAIL"] : []),
	defaultEnabled: (category: Category): boolean => category !== "MARKETING",
	interruptiveChannels: ["PUSH"],
};

const preferences = new ChannelPreferences<Category, Channel>(POLICY);

function stored(category: Category, channel: Channel, enabled: boolean, tenantKey: string = PLATFORM_PREFERENCE_KEY): Preference {
	return { tenantKey, category, channel, enabled };
}

describe("ChannelPreferences", () => {
	it("reports the product's locked channels", () => {
		expect(preferences.mandatoryChannels("SECURITY")).toEqual(["IN_APP", "EMAIL"]);
		expect(preferences.isLocked("SECURITY", "EMAIL")).toBe(true);
		expect(preferences.isLocked("SECURITY", "PUSH")).toBe(false);
		expect(preferences.isLocked("ACCOUNT", "EMAIL")).toBe(false);
	});

	it("keeps a locked channel on, whatever was stored", () => {
		expect(preferences.isEnabled([stored("SECURITY", "EMAIL", false), stored("SECURITY", "EMAIL", false, TENANT)], TENANT, "SECURITY", "EMAIL")).toBe(true);
	});

	it("prefers a tenant's own choice to the platform's, and ignores other tenants'", () => {
		const rows = [stored("ACCOUNT", "EMAIL", false), stored("ACCOUNT", "EMAIL", true, TENANT)];
		expect(preferences.isEnabled(rows, TENANT, "ACCOUNT", "EMAIL")).toBe(true);
		expect(preferences.isEnabled(rows, null, "ACCOUNT", "EMAIL")).toBe(false);
		expect(preferences.isEnabled(rows, "another-tenant", "ACCOUNT", "EMAIL")).toBe(false);
	});

	it("falls back to the product's default when nothing matching was stored", () => {
		const rows = [stored("ACCOUNT", "PUSH", false)];
		expect(preferences.isEnabled(rows, TENANT, "ACCOUNT", "EMAIL")).toBe(true);
		expect(preferences.isEnabled(rows, TENANT, "MARKETING", "EMAIL")).toBe(false);
		expect(preferences.isEnabled([], null, "MARKETING", "IN_APP")).toBe(false);
	});

	it("lets consent switch a default-off category on", () => {
		expect(preferences.isEnabled([stored("MARKETING", "EMAIL", true)], null, "MARKETING", "EMAIL")).toBe(true);
	});

	it("holds back only the channels the product says interrupt", () => {
		expect(preferences.isInterruptive("PUSH")).toBe(true);
		expect(preferences.isInterruptive("EMAIL")).toBe(false);
	});
});
