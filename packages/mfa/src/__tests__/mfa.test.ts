import { generateSync } from "otplib";
import { describe, expect, it } from "vitest";

import { BackupCodeGenerator, DEFAULT_BACKUP_CODE_CHARSET, TOTP_PERIOD_SECONDS, TotpAuthenticator } from "../index";

const NOW_MS = 1_800_000_000_000;
const EPOCH = NOW_MS / 1000;
const STEP = Math.floor(EPOCH / TOTP_PERIOD_SECONDS);

describe("TotpAuthenticator", () => {
	const totp = new TotpAuthenticator(() => NOW_MS);
	const secret = totp.generateSecret();
	const codeAt = (epoch: number): string => generateSync({ secret, epoch });

	it("accepts the current code and one period of skew either way, naming the step", () => {
		expect(totp.verify(codeAt(EPOCH), secret, null)).toStrictEqual({ valid: true, timeStep: STEP });
		expect(totp.verify(codeAt(EPOCH - TOTP_PERIOD_SECONDS), secret, null)).toStrictEqual({ valid: true, timeStep: STEP - 1 });
		expect(totp.verify(codeAt(EPOCH + TOTP_PERIOD_SECONDS), secret, null)).toStrictEqual({ valid: true, timeStep: STEP + 1 });
	});

	it("refuses a code too far off, a wrong code, and a replay of a consumed step", () => {
		expect(totp.verify(codeAt(EPOCH - 3 * TOTP_PERIOD_SECONDS), secret, null)).toStrictEqual({ valid: false });
		expect(totp.verify("000000", totp.generateSecret(), null).valid).toBe(false);
		expect(totp.verify(codeAt(EPOCH), secret, STEP)).toStrictEqual({ valid: false });
	});

	it("builds the enrolment URI, and reads the real clock by default", () => {
		expect(totp.keyUri({ issuer: "Acme", label: "sam@example.com", secret })).toMatch(new RegExp(`^otpauth://totp/Acme:sam%40example\\.com\\?secret=${secret}`, "u"));
		const live = new TotpAuthenticator();
		const liveSecret = live.generateSecret();
		expect(live.verify(generateSync({ secret: liveSecret }), liveSecret, null).valid).toBe(true);
	});
});

describe("BackupCodeGenerator", () => {
	it("draws ten 16-character codes from the unambiguous alphabet by default", () => {
		const codes = new BackupCodeGenerator().generate();
		expect(codes).toHaveLength(10);
		const allowed = new RegExp(`^[${DEFAULT_BACKUP_CODE_CHARSET}]{16}$`, "u");
		expect(codes.every((code: string): boolean => allowed.test(code))).toBe(true);
		expect(new Set(codes).size).toBe(10);
	});

	it("takes its own count, length and alphabet", () => {
		expect(new BackupCodeGenerator({ count: 3, length: 4, charset: "A" }).generate()).toStrictEqual(["AAAA", "AAAA", "AAAA"]);
	});
});
