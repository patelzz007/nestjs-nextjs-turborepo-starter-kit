import * as crypto from "crypto";

import { InternalServerErrorException } from "@nestjs/common";
import { beforeEach, describe, expect, it } from "vitest";

import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import type { TypedConfigService } from "../../../../../config/typed-config.service";
import { SecretEncryptionService } from "../secret-encryption.service";

const BASE_MFA = createTestTypedConfig().mfa;

/** A config whose key ring is `keys` (everything else as the test environment has it). */
function configWithKeys(keys: Readonly<Record<number, string>>): Pick<TypedConfigService, "mfa"> {
	return { mfa: { ...BASE_MFA, encryptionKeys: keys } };
}

function makeKeyMaterial(seed: string): string {
	return crypto.createHash("sha256").update(seed).digest("base64");
}

describe("SecretEncryptionService", () => {
	const keyV1 = makeKeyMaterial("mfa-key-v1");
	const keyV2 = makeKeyMaterial("mfa-key-v2");

	let service: SecretEncryptionService;

	beforeEach(() => {
		service = new SecretEncryptionService(configWithKeys({ 1: keyV1, 2: keyV2 }));
	});

	it("round-trips encrypt and decrypt with the same context", () => {
		const plaintext = "JBSWY3DPEHPK3PXP";
		const encrypted = service.encrypt(plaintext, "totp-secret");

		const decrypted = service.decrypt(encrypted, "totp-secret");

		expect(decrypted).toBe(plaintext);
		expect(encrypted.keyVersion).toBe(2);
	});

	it("fails decryption when the AAD context does not match", () => {
		const encrypted = service.encrypt("secret-value", "totp-pending");

		expect(() => service.decrypt(encrypted, "totp-secret")).toThrow(InternalServerErrorException);
	});

	it("decrypts secrets encrypted with an older key version", () => {
		const legacyService = new SecretEncryptionService(configWithKeys({ 1: keyV1 }));
		const encrypted = legacyService.encrypt("legacy-secret", "totp-secret");

		const rotatedService = new SecretEncryptionService(configWithKeys({ 1: keyV1, 2: keyV2 }));
		const decrypted = rotatedService.decrypt(encrypted, "totp-secret");

		expect(decrypted).toBe("legacy-secret");
		expect(encrypted.keyVersion).toBe(1);
	});

	it("refuses a stored secret with a malformed IV or a ciphertext no longer than its tag", () => {
		const encrypted = service.encrypt("secret-value", "totp-secret");

		expect(() => service.decrypt({ ...encrypted, iv: Buffer.alloc(4).toString("base64") }, "totp-secret")).toThrow("Invalid MFA secret IV length");
		expect(() => service.decrypt({ ...encrypted, ciphertext: Buffer.alloc(16).toString("base64") }, "totp-secret")).toThrow("Invalid MFA secret ciphertext");
	});

	it("refuses a secret whose key version is missing or empty", () => {
		const encrypted = service.encrypt("secret-value", "totp-secret");

		expect(() => service.decrypt({ ...encrypted, keyVersion: 9 }, "totp-secret")).toThrow("Missing MFA encryption key for version 9");
		expect(() => new SecretEncryptionService(configWithKeys({ 1: "" })).encrypt("secret-value", "totp-secret")).toThrow("Missing MFA encryption key for version 1");
	});

	it("refuses a key ring with no usable version, or a key of the wrong length", () => {
		expect(() => new SecretEncryptionService(configWithKeys({}))).toThrow("No MFA encryption keys configured");
		expect(() => new SecretEncryptionService(configWithKeys({ 0: keyV1 }))).toThrow("No MFA encryption keys configured");
		expect(() => new SecretEncryptionService(configWithKeys({ 1: Buffer.alloc(8).toString("base64") })).encrypt("secret-value", "totp-secret")).toThrow(
			"MFA encryption key version 1 must decode to 32 bytes",
		);
	});
});
