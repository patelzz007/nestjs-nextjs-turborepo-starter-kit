import { describe, expect, it } from "vitest";

import {
	epochOrNullJson,
	PersonalDataErasureRegistry,
	PersonalDataExportRegistry,
	rowsToJson,
	type ErasureBlocker,
	type PersonalDataEraser,
	type PersonalDataExporter,
} from "../index";

interface Subject {
	readonly userId: string;
}

interface Gateway {
	readonly name: string;
}

const SECTION = /^[a-z]+(?:-[a-z]+)*$/u;

function parseSection(section: string): string {
	if (!SECTION.test(section)) {
		throw new Error(`Not a section name: ${section}`);
	}
	return section;
}

function exporter(section: string): PersonalDataExporter<Subject> {
	return { section, description: section, export: () => Promise.resolve({ records: 0, data: [] }) };
}

function eraser(section: string): PersonalDataEraser<Subject> {
	return { section, erase: (): Promise<number> => Promise.resolve(0) };
}

function blocker(name: string): ErasureBlocker {
	return { name, blockers: (): Promise<readonly string[]> => Promise.resolve([]) };
}

const MISSING = "No account gateway: the accounts module must provide it";

describe("PersonalDataExportRegistry", () => {
	it("lists every exporter by section name, so the archive and manifest have a stable order", () => {
		const registry = new PersonalDataExportRegistry<Subject>(parseSection);
		registry.register(exporter("notifications"));
		registry.register(exporter("account"));
		registry.register(exporter("claims"));

		expect(registry.exporters().map((entry) => entry.section)).toStrictEqual(["account", "claims", "notifications"]);
	});

	it("refuses two exporters for one section, and a name the product's rule rejects", () => {
		const registry = new PersonalDataExportRegistry<Subject>(parseSection);
		registry.register(exporter("account"));

		expect((): void => {
			registry.register(exporter("account"));
		}).toThrow('Two exporters claim the personal-data section "account"');
		expect((): void => {
			registry.register(exporter("../secrets"));
		}).toThrow("Not a section name: ../secrets");
	});
});

describe("PersonalDataErasureRegistry", () => {
	it("lists every eraser and blocker in a stable order, whatever order they registered in", () => {
		const registry = new PersonalDataErasureRegistry<Subject, Gateway>({ missingGatewayMessage: MISSING });
		registry.registerEraser(eraser("notifications"));
		registry.registerEraser(eraser("claims"));
		registry.registerBlocker(blocker("payments"));
		registry.registerBlocker(blocker("ownership"));

		expect(registry.erasers().map((each) => each.section)).toEqual(["claims", "notifications"]);
		expect(registry.blockers().map((each) => each.name)).toEqual(["ownership", "payments"]);
	});

	it("refuses a second eraser for one section and a second blocker of one name", () => {
		const registry = new PersonalDataErasureRegistry<Subject, Gateway>({ missingGatewayMessage: MISSING });
		registry.registerEraser(eraser("claims"));
		registry.registerBlocker(blocker("ownership"));

		expect(() => {
			registry.registerEraser(eraser("claims"));
		}).toThrow('Two erasers claim the section "claims"');
		expect(() => {
			registry.registerBlocker(blocker("ownership"));
		}).toThrow('Two erasure blockers are named "ownership"');
	});

	it("hands out the account gateway once provided, only one, and fails loudly before it is", () => {
		const gateway: Gateway = { name: "accounts" };
		const registry = new PersonalDataErasureRegistry<Subject, Gateway>({ missingGatewayMessage: MISSING });

		expect(() => registry.accountGateway()).toThrow(MISSING);
		registry.provideAccountGateway(gateway);
		expect(registry.accountGateway()).toBe(gateway);
		expect(() => {
			registry.provideAccountGateway(gateway);
		}).toThrow("The erasure account gateway is provided twice");
	});
});

describe("export JSON", () => {
	it("turns BigInt columns into numbers and dates into ISO strings, keeping nulls", () => {
		expect(rowsToJson([{ id: "a", at: 5n, when: new Date(0), none: null, meta: { ok: true } }])).toEqual([
			{ id: "a", at: 5, when: "1970-01-01T00:00:00.000Z", none: null, meta: { ok: true } },
		]);
		expect(epochOrNullJson(7n)).toBe(7);
		expect(epochOrNullJson(null)).toBeNull();
	});
});
