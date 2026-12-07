/**
 * Key-management port for tenant envelope encryption: a provider wraps and
 * unwraps tenant data keys (DEKs) with a key-encryption key (KEK) it
 * holds. The service never sees KEK material — only the provider's key id,
 * which is stored with every wrapped DEK so a later KEK rotation can still
 * unwrap it and `rewrap` can move it to the current KEK.
 */
export interface WrappedDataKey {
	/** Provider key id of the KEK that wrapped this DEK (e.g. `local-dev-kek/v2`). */
	readonly kmsKeyId: string;
	/** Provider-specific serialized ciphertext of the DEK. */
	readonly wrappedKey: string;
}

export interface TenantKeyManagementPort {
	/** Key id new DEKs are wrapped with. */
	currentKeyId(): string;
	wrapDataKey(dataKey: Buffer): Promise<WrappedDataKey>;
	/** Throws when the KEK is unavailable or the wrapped key does not authenticate. */
	unwrapDataKey(wrapped: WrappedDataKey): Promise<Buffer>;
}

/** Nest injection token of the configured {@link TenantKeyManagementPort}. */
export const TENANT_KEY_MANAGEMENT: unique symbol = Symbol("TENANT_KEY_MANAGEMENT");

/**
 * The KEK a wrapped key names is not configured (retired and removed before re-wrap, or an unknown provider id).
 *
 * **How to use:** catch it to report which key id is missing from the ring.
 * **Where to use:** thrown by key-management providers.
 * **Design:** a typed error carrying the key id (Liskov: an `Error` callers can narrow with `instanceof`).
 */
export class TenantKekUnavailableError extends Error {
	/** The provider key id that could not be found. */
	public readonly kmsKeyId: string;

	/**
	 * Names the unavailable key id.
	 *
	 * **How to use:** `throw new TenantKekUnavailableError(wrapped.kmsKeyId)`.
	 * **Where to use:** inside a {@link TenantKeyManagementPort} implementation.
	 * **Design:** typed error constructor.
	 */
	public constructor(kmsKeyId: string) {
		super(`Tenant key-encryption key ${kmsKeyId} is not available to this provider`);
		this.kmsKeyId = kmsKeyId;
		this.name = "TenantKekUnavailableError";
	}
}
