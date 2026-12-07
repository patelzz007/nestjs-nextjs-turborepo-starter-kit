// ============================================
// destination-hash.ts — how a delivery log and a suppression list key a destination
// ============================================

import { createHash } from "node:crypto";

/**
 * The lookup key of an address: a SHA-256 of its trimmed, lower-cased form — never the address itself.
 *
 * **Design:** pure function; the same address always gives the same key, so a bounce, a complaint and a
 * suppression check all meet on it without the log holding personal data.
 *
 * **How to use:** `await store.isSuppressed("EMAIL", destinationHash(profile.email))`.
 *
 * **Where to use:** wherever a destination is stored or looked up: suppression lists, provider webhooks, caps.
 */
export function destinationHash(address: string): string {
	return createHash("sha256").update(address.trim().toLowerCase()).digest("hex");
}
