import { describe, expect, it } from "vitest";

import { PasskeyCredentialIdSchema, PasskeyNameSchema, PasskeyRegistrationResponseSchema, ReportedPasskeyTransportsSchema } from "../contracts/index";

describe("the passkey contracts", () => {
	it("keep the transports a browser reports that are known, dropping a newer one instead of failing", () => {
		expect(ReportedPasskeyTransportsSchema.parse(["internal", "quantum-link", "hybrid"])).toStrictEqual(["internal", "hybrid"]);
	});

	it("accept a registration response with unknown extra fields stripped, and refuse a padded credential id", () => {
		const response = {
			id: "Y3JlZA",
			rawId: "Y3JlZA",
			response: { clientDataJSON: "e30", attestationObject: "o2Nmb3Jt", transports: ["usb"], futureField: 1 },
			clientExtensionResults: {},
			type: "public-key",
		};
		expect(PasskeyRegistrationResponseSchema.parse(response).response).toStrictEqual({ clientDataJSON: "e30", attestationObject: "o2Nmb3Jt", transports: ["usb"] });
		expect(PasskeyCredentialIdSchema.safeParse("Y3JlZA==").success).toBe(false);
	});

	it("trim a passkey's name and bound its length", () => {
		expect(PasskeyNameSchema.parse("  Work laptop  ")).toBe("Work laptop");
		expect(PasskeyNameSchema.safeParse(" ").success).toBe(false);
		expect(PasskeyNameSchema.safeParse("x".repeat(65)).success).toBe(false);
	});
});
