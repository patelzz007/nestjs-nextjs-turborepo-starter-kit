import type { CdnCacheInvalidator, CdnInvalidationRequest } from "../ports/cdn-cache.port";

/**
 * Invalidator for providers that serve public assets without a CDN cache
 * (local: by file id through the API; Firebase: token URLs revoked at once).
 * Their withdrawals never report cached keys, so a request with keys means the
 * wiring is wrong — it fails loudly instead of pretending to purge.
 *
 * **How to use:** `{ provide: CDN_CACHE_INVALIDATOR, useClass: NoCdnCacheInvalidator }` for the local and Firebase providers.
 * **Where to use:** storage providers without a CDN.
 * **Design:** Null Object for the `CdnCacheInvalidator` port, failing fast on misuse.
 */
export class NoCdnCacheInvalidator implements CdnCacheInvalidator {
	/**
	 * Accepts an empty purge; refuses one that names keys.
	 *
	 * **How to use:** `await invalidator.invalidate({ reference, objectKeys })`.
	 * **Where to use:** the CDN purge job, through the port.
	 * **Design:** Null Object behaviour with a guard (a mis-wired provider surfaces at once).
	 */
	public invalidate(request: CdnInvalidationRequest): Promise<void> {
		if (request.objectKeys.length === 0) {
			return Promise.resolve();
		}
		return Promise.reject(new Error(`No CDN is configured for this storage provider; cannot invalidate ${String(request.objectKeys.length)} key(s) (${request.reference})`));
	}
}
