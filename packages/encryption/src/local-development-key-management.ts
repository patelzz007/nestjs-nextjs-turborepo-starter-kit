import { createHash } from "node:crypto";

import { formatGcmEnvelope, gcmDecrypt, gcmEncrypt, type GcmEnvelope, GcmEnvelopeError, parseGcmEnvelope } from "./aes-256-gcm";
import { TenantKekUnavailableError, type TenantKeyManagementPort, type WrappedDataKey } from "./tenant-key-management.port";

/** Key ids issued by the local provider: `local-dev-kek/v<version>`. */
export const LOCAL_KEK_ID_PREFIX = "local-dev-kek/v";
const LOCAL_KEK_ID_PATTERN = /^local-dev-kek\/v(?<version>[1-9]\d*)$/;

/**
 * Key id written by the pre-versioning pilot implementation. Those DEKs were
 * wrapped with KEK version 1 material, either raw (base64-decoded) or — in the
 * earliest builds — as `sha256(<base64 text>)`. Both candidates are tried; GCM
 * authentication rejects the wrong one. `rewrap` moves them to a versioned id.
 */
export const LEGACY_PILOT_KEK_ID = "local:pilot";
const LEGACY_PILOT_KEK_VERSION = 1;

/**
 * The data key `envelope` holds under `key`, or null when it does not authenticate (the only way `gcmDecrypt` fails).
 *
 * **Design:** a total helper for trying candidate keys.
 */
function decryptOrNull(key: Buffer, envelope: GcmEnvelope): Buffer | null {
	try {
		return gcmDecrypt(key, envelope);
	} catch {
		return null;
	}
}

/**
 * The key id the local provider issues for a KEK version (`local-dev-kek/v2`).
 *
 * **How to use:** `localKekId(2)`.
 * **Where to use:** tests and tooling that name a local KEK.
 * **Design:** pure function (one naming rule).
 */
export function localKekId(version: number): string {
	return `${LOCAL_KEK_ID_PREFIX}${String(version)}`;
}

/**
 * LOCAL / DEVELOPMENT key-management provider: the KEK ring comes from the
 * environment (`TENANT_ENCRYPTION_MASTER_KEY[_VERSION]`,
 * `TENANT_ENCRYPTION_PREVIOUS_MASTER_KEYS`) and wrapping is AES-256-GCM in
 * process. Selected by `TENANT_KMS_PROVIDER=local`, which production must set
 * explicitly (config/api-config.schema.ts).
 *
 * **How to use:** `new LocalDevelopmentKeyManagementService(2, currentKek, new Map([[1, previousKek]]))`.
 * **Where to use:** local development and tests; production binds a managed KMS behind the same port.
 * **Design:** Adapter implementing {@link TenantKeyManagementPort} (Liskov: interchangeable with a managed KMS).
 */
export class LocalDevelopmentKeyManagementService implements TenantKeyManagementPort {
	private readonly _keys: ReadonlyMap<number, Buffer>;
	private readonly _currentVersion: number;

	/**
	 * The KEK ring: the current version and key, plus the previous versions still needed to unwrap.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection of key material (never read from the environment here).
	 */
	public constructor(currentVersion: number, currentKey: Buffer, previousKeys: ReadonlyMap<number, Buffer>) {
		this._currentVersion = currentVersion;
		this._keys = new Map([...previousKeys, [currentVersion, currentKey]]);
	}

	/**
	 * The id new data keys are wrapped with.
	 *
	 * **How to use:** stored next to every wrapped key.
	 * **Where to use:** wrapping, and the re-wrap job's target.
	 * **Design:** port method.
	 */
	public currentKeyId(): string {
		return localKekId(this._currentVersion);
	}

	/**
	 * In-process wrap; the port is async because managed KMS providers are remote. A throw becomes a rejection.
	 *
	 * **How to use:** `const wrapped = await kms.wrapDataKey(dek)`.
	 * **Where to use:** creating a tenant's data key.
	 * **Design:** port method.
	 */
	public wrapDataKey(dataKey: Buffer): Promise<WrappedDataKey> {
		return new Promise<WrappedDataKey>((resolve) => {
			resolve({ kmsKeyId: this.currentKeyId(), wrappedKey: formatGcmEnvelope(gcmEncrypt(this.requireKey(this._currentVersion, this.currentKeyId()), dataKey)) });
		});
	}

	/**
	 * The data key, under whichever ring version (or the legacy pilot id) wrapped it.
	 *
	 * **How to use:** `const dek = await kms.unwrapDataKey(row)`.
	 * **Where to use:** reading a tenant's data key.
	 * **Design:** port method; a throw becomes a rejection.
	 */
	public unwrapDataKey(wrapped: WrappedDataKey): Promise<Buffer> {
		return new Promise<Buffer>((resolve) => {
			resolve(this.unwrapNow(wrapped));
		});
	}

	/**
	 * The synchronous unwrap behind {@link unwrapDataKey}.
	 *
	 * **Design:** dispatch on the key id (versioned or legacy).
	 */
	private unwrapNow(wrapped: WrappedDataKey): Buffer {
		const envelope = parseGcmEnvelope(wrapped.wrappedKey);
		if (wrapped.kmsKeyId === LEGACY_PILOT_KEK_ID) {
			return this.unwrapLegacyPilot(envelope);
		}
		const match = LOCAL_KEK_ID_PATTERN.exec(wrapped.kmsKeyId);
		const version: string | undefined = match?.groups?.version;
		if (version === undefined) {
			throw new TenantKekUnavailableError(wrapped.kmsKeyId);
		}
		return gcmDecrypt(this.requireKey(Number(version), wrapped.kmsKeyId), envelope);
	}

	/**
	 * A pilot-era key: tries the raw and the hashed form of KEK version 1 (GCM rejects the wrong one).
	 *
	 * **Design:** backward-compatibility path, isolated in one method.
	 */
	private unwrapLegacyPilot(envelope: GcmEnvelope): Buffer {
		const material: Buffer = this.requireKey(LEGACY_PILOT_KEK_VERSION, LEGACY_PILOT_KEK_ID);
		const candidates: readonly Buffer[] = [material, createHash("sha256").update(material.toString("base64")).digest()];
		for (const candidate of candidates) {
			const dataKey: Buffer | null = decryptOrNull(candidate, envelope);
			if (dataKey !== null) {
				return dataKey;
			}
		}
		throw new GcmEnvelopeError(`Wrapped key ${LEGACY_PILOT_KEK_ID} does not authenticate under KEK version ${String(LEGACY_PILOT_KEK_VERSION)}`);
	}

	/**
	 * The ring's key of `version`, or {@link TenantKekUnavailableError}.
	 *
	 * **Design:** fail-fast lookup.
	 */
	private requireKey(version: number, kmsKeyId: string): Buffer {
		const key: Buffer | undefined = this._keys.get(version);
		if (key === undefined) {
			throw new TenantKekUnavailableError(kmsKeyId);
		}
		return key;
	}
}
