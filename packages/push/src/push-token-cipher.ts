/**
 * Encrypts push device tokens (and installation IDs) at rest: a stolen database must not hand out working push
 * addresses. Each value is bound to its device, so a ciphertext copied to another row does not decrypt.
 *
 * **How to use:** `const stored = cipher.encrypt(token, deviceId);` on registration and
 * `cipher.decrypt(stored, deviceId)` before a send; check `available` first (no keys configured means no push).
 * **Where to use:** the product's device registry, implemented over its key management (e.g. AES-GCM with
 * `@kit/encryption`).
 * **Design:** DIP — the push layer depends on this port, never on a cipher or a key store; ISP — three members.
 */
export interface PushTokenCipher {
	/** Whether keys are configured: without them devices cannot register and nothing is sent. */
	readonly available: boolean;
	encrypt(token: string, deviceId: string): string;
	decrypt(ciphertext: string, deviceId: string): string;
}
