import { describe, expect, it } from "vitest";

import { PersonalDataExportRegistry, type PersonalDataExporter } from "../personal-data-export.registry";

// Ordering and duplicate refusal are @kit/personal-data's (tested there); this covers the product's section-name rule.

function exporter(section: string): PersonalDataExporter {
	return { section, description: section, export: () => Promise.resolve({ records: 0, data: [] }) };
}

describe("PersonalDataExportRegistry", () => {
	it("accepts a section the shared section-name rule allows, and refuses one that can't be a file name", () => {
		const registry = new PersonalDataExportRegistry();
		registry.register(exporter("account"));

		expect(registry.exporters().map((entry) => entry.section)).toStrictEqual(["account"]);
		expect((): void => {
			registry.register(exporter("../secrets"));
		}).toThrow();
	});
});
