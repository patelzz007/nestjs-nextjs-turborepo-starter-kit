import { describe, expect, it } from "vitest";

import { MISSING_ERASURE_GATEWAY_MESSAGE, PersonalDataErasureRegistry, type ErasureAccountGateway } from "../personal-data-erasure.registry";

// Registration order, duplicates and the gateway hand-off are @kit/personal-data's (tested there); this covers the binding.

const GATEWAY: ErasureAccountGateway = {
	confirmPassword: (): Promise<boolean> => Promise.resolve(true),
	emailOf: (): Promise<string | null> => Promise.resolve(null),
	endSessions: (): Promise<void> => Promise.resolve(),
	tombstone: (): Promise<void> => Promise.resolve(),
};

describe("PersonalDataErasureRegistry", () => {
	it("names IdentityModule when erasure runs before identity provided the gateway", () => {
		expect(MISSING_ERASURE_GATEWAY_MESSAGE).toBe("No erasure account gateway: IdentityModule must provide it");
		expect(() => new PersonalDataErasureRegistry().accountGateway()).toThrow(MISSING_ERASURE_GATEWAY_MESSAGE);
	});

	it("hands out identity's account gateway once provided", () => {
		const registry = new PersonalDataErasureRegistry();
		registry.provideAccountGateway(GATEWAY);

		expect(registry.accountGateway()).toBe(GATEWAY);
	});
});
