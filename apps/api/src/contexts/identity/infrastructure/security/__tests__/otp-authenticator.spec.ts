import { BACKUP_CODE_CHARSET, BACKUP_CODE_COUNT, BACKUP_CODE_LENGTH } from "@workspace/shared";
import { generateSync } from "otplib";
import { describe, expect, it } from "vitest";

import { OtpAuthenticator } from "../otp-authenticator";

const authenticator = new OtpAuthenticator();

describe("OtpAuthenticator", () => {
	it("issues a secret and the key URI an authenticator app scans", () => {
		const secret: string = authenticator.generateSecret();

		expect(authenticator.keyUri({ issuer: "Acme", label: "ann@acme.test", secret })).toMatch(/^otpauth:\/\/totp\/.*secret=/u);
	});

	it("accepts the current code with its time step, and refuses a wrong one", () => {
		const secret: string = authenticator.generateSecret();
		const token: string = generateSync({ secret });

		const verification = authenticator.verify(token, secret, null);

		expect(verification.valid).toBe(true);
		expect(authenticator.verify(token === "000000" ? "111111" : "000000", secret, null)).toEqual({ valid: false });
	});

	it("refuses a replay of a time step already consumed", () => {
		const secret: string = authenticator.generateSecret();
		const token: string = generateSync({ secret });
		const accepted = authenticator.verify(token, secret, null);
		if (!accepted.valid) {
			throw new Error("the current code was not accepted");
		}

		expect(authenticator.verify(token, secret, accepted.timeStep)).toEqual({ valid: false });
	});

	it("generates the configured number of backup codes from the shared alphabet", () => {
		const codes: string[] = authenticator.generateBackupCodes();

		expect(codes).toHaveLength(BACKUP_CODE_COUNT);
		for (const code of codes) {
			expect(code).toHaveLength(BACKUP_CODE_LENGTH);
			expect(code.split("").every((char: string): boolean => BACKUP_CODE_CHARSET.includes(char))).toBe(true);
		}
	});
});
