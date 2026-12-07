import { createHash, randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
	AES_256_KEY_BYTES,
	formatGcmEnvelope,
	gcmEncrypt,
	GcmEnvelopeError,
	LEGACY_PILOT_KEK_ID,
	LOCAL_KEK_ID_PREFIX,
	localKekId,
	LocalDevelopmentKeyManagementService,
	TENANT_KEY_MANAGEMENT,
	TenantKekUnavailableError,
} from "../index";

const KEY_V1 = randomBytes(AES_256_KEY_BYTES);
const KEY_V2 = randomBytes(AES_256_KEY_BYTES);
const DATA_KEY = randomBytes(AES_256_KEY_BYTES);

describe("LocalDevelopmentKeyManagementService", () => {
	const kms = new LocalDevelopmentKeyManagementService(2, KEY_V2, new Map([[1, KEY_V1]]));

	it("wraps under the current version and unwraps what it wrapped", async () => {
		const wrapped = await kms.wrapDataKey(DATA_KEY);
		expect(wrapped.kmsKeyId).toBe(`${LOCAL_KEK_ID_PREFIX}2`);
		expect(kms.currentKeyId()).toBe(localKekId(2));
		await expect(kms.unwrapDataKey(wrapped)).resolves.toStrictEqual(DATA_KEY);
	});

	it("unwraps a key wrapped under a previous version still in the ring", async () => {
		const wrapped = { kmsKeyId: localKekId(1), wrappedKey: formatGcmEnvelope(gcmEncrypt(KEY_V1, DATA_KEY)) };
		await expect(kms.unwrapDataKey(wrapped)).resolves.toStrictEqual(DATA_KEY);
	});

	it("refuses a version that is not in the ring, and a key id it never issues", async () => {
		const wrapped = { kmsKeyId: localKekId(3), wrappedKey: formatGcmEnvelope(gcmEncrypt(KEY_V1, DATA_KEY)) };
		await expect(kms.unwrapDataKey(wrapped)).rejects.toStrictEqual(new TenantKekUnavailableError(localKekId(3)));
		await expect(kms.unwrapDataKey({ ...wrapped, kmsKeyId: "aws-kms/alias/x" })).rejects.toBeInstanceOf(TenantKekUnavailableError);
		await expect(new LocalDevelopmentKeyManagementService(1, KEY_V1, new Map()).unwrapDataKey(wrapped)).rejects.toMatchObject({ kmsKeyId: localKekId(3) });
	});

	it("unwraps the pilot's legacy keys, wrapped under the raw version-1 key or its sha256 form, and refuses one that authenticates under neither", async () => {
		const raw = { kmsKeyId: LEGACY_PILOT_KEK_ID, wrappedKey: formatGcmEnvelope(gcmEncrypt(KEY_V1, DATA_KEY)) };
		const hashed = createHash("sha256").update(KEY_V1.toString("base64")).digest();
		const earliest = { kmsKeyId: LEGACY_PILOT_KEK_ID, wrappedKey: formatGcmEnvelope(gcmEncrypt(hashed, DATA_KEY)) };
		const foreign = { kmsKeyId: LEGACY_PILOT_KEK_ID, wrappedKey: formatGcmEnvelope(gcmEncrypt(randomBytes(AES_256_KEY_BYTES), DATA_KEY)) };

		await expect(kms.unwrapDataKey(raw)).resolves.toStrictEqual(DATA_KEY);
		await expect(kms.unwrapDataKey(earliest)).resolves.toStrictEqual(DATA_KEY);
		await expect(kms.unwrapDataKey(foreign)).rejects.toBeInstanceOf(GcmEnvelopeError);
	});
});

describe("the key-management port", () => {
	it("names its injection token, and names the unavailable key in its error", () => {
		expect(TENANT_KEY_MANAGEMENT.description).toBe("TENANT_KEY_MANAGEMENT");
		const error = new TenantKekUnavailableError("local-dev-kek/v7");
		expect({ name: error.name, kmsKeyId: error.kmsKeyId, message: error.message }).toStrictEqual({
			name: "TenantKekUnavailableError",
			kmsKeyId: "local-dev-kek/v7",
			message: "Tenant key-encryption key local-dev-kek/v7 is not available to this provider",
		});
	});
});
