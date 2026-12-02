import { passkeyFlagParam, TwoFactorRouteParamsSchema, VerifyDeviceRouteParamsSchema } from "../sign-in-steps";

describe("the sign-in step routes' params", () => {
	it("writes whether a passkey may finish the sign-in, and reads it back, a missing flag as no", () => {
		expect(passkeyFlagParam(true)).toBe("1");
		expect(passkeyFlagParam(false)).toBe("0");
		expect(TwoFactorRouteParamsSchema.parse({ tempToken: "temp-1", passkey: passkeyFlagParam(true) })).toStrictEqual({ tempToken: "temp-1", passkey: true });
		expect(TwoFactorRouteParamsSchema.parse({ tempToken: "temp-1" })).toStrictEqual({ tempToken: "temp-1", passkey: false });
	});

	it("refuses a step without its reference", () => {
		expect(TwoFactorRouteParamsSchema.safeParse({ tempToken: "" }).success).toBe(false);
		expect(VerifyDeviceRouteParamsSchema.safeParse({}).success).toBe(false);
	});
});
