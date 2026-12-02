// The settings page opens on the first section the admin may open, in the page's order, and on their own profile
// when they may open none of them.
import { describe, expect, it } from "vitest";

import { activeAdminSettingsSection, firstSettingsSectionHref } from "@/lib/navigation/settings-sections";
import { ROUTES } from "@/lib/routes";

describe("firstSettingsSectionHref", (): void => {
	it("picks the first section the admin may open", (): void => {
		expect(firstSettingsSectionHref((href: string): boolean => href === ROUTES.account.security)).toBe(ROUTES.account.security);
	});

	it("falls back to the admin's own profile when no section is open to them", (): void => {
		expect(firstSettingsSectionHref((): boolean => false)).toBe(ROUTES.account.profile);
	});
});

describe("activeAdminSettingsSection", (): void => {
	it("marks a section active on its own page and on pages under it, and none elsewhere", (): void => {
		expect(activeAdminSettingsSection(ROUTES.account.security)).toBe("security");
		expect(activeAdminSettingsSection(`${ROUTES.account.security}/devices`)).toBe("security");
		expect(activeAdminSettingsSection("/somewhere-else")).toBeUndefined();
	});
});
