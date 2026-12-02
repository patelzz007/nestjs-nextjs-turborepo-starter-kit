import { describe, expect, it } from "vitest";

import { PersonalDataErasureRegistry, type ErasureAccountGateway, type ErasureBlocker, type PersonalDataEraser } from "../personal-data-erasure.registry";

function eraser(section: string): PersonalDataEraser {
	return { section, erase: (): Promise<number> => Promise.resolve(0) };
}

function blocker(name: string): ErasureBlocker {
	return { name, blockers: (): Promise<readonly string[]> => Promise.resolve([]) };
}

const GATEWAY: ErasureAccountGateway = {
	confirmPassword: (): Promise<boolean> => Promise.resolve(true),
	emailOf: (): Promise<string | null> => Promise.resolve(null),
	endSessions: (): Promise<void> => Promise.resolve(),
	tombstone: (): Promise<void> => Promise.resolve(),
};

describe("PersonalDataErasureRegistry", () => {
	it("lists every eraser and blocker in a stable order, whatever order they registered in", () => {
		const registry = new PersonalDataErasureRegistry();
		registry.registerEraser(eraser("notifications"));
		registry.registerEraser(eraser("claims"));
		registry.registerBlocker(blocker("payments"));
		registry.registerBlocker(blocker("ownership"));

		expect(registry.erasers().map((each) => each.section)).toEqual(["claims", "notifications"]);
		expect(registry.blockers().map((each) => each.name)).toEqual(["ownership", "payments"]);
	});

	it("refuses a second eraser for one section and a second blocker of one name", () => {
		const registry = new PersonalDataErasureRegistry();
		registry.registerEraser(eraser("claims"));
		registry.registerBlocker(blocker("ownership"));

		expect(() => {
			registry.registerEraser(eraser("claims"));
		}).toThrow('Two erasers claim the section "claims"');
		expect(() => {
			registry.registerBlocker(blocker("ownership"));
		}).toThrow('Two erasure blockers are named "ownership"');
	});

	it("hands out identity's account gateway once provided, and only one", () => {
		const registry = new PersonalDataErasureRegistry();
		registry.provideAccountGateway(GATEWAY);

		expect(registry.accountGateway()).toBe(GATEWAY);
		expect(() => {
			registry.provideAccountGateway(GATEWAY);
		}).toThrow("The erasure account gateway is provided twice");
	});

	it("fails loudly when erasure runs before identity provided the gateway", () => {
		expect(() => new PersonalDataErasureRegistry().accountGateway()).toThrow("No erasure account gateway: IdentityModule must provide it");
	});
});
