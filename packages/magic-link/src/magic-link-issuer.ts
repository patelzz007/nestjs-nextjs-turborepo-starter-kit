import { numericCode, randomToken, tokenDigest } from "@kit/encryption";
import type { PasswordHasher } from "@kit/password";

import { MAGIC_LINK_CODE_LENGTH } from "./contracts/index";
import { DEFAULT_MAGIC_LINK_TTL_MS, MagicLink } from "./magic-link";

/** A new link's secrets: the two to email once (never stored) and their stored forms. */
export interface MagicLinkSecrets {
	/** The 64-hex token the link's URL carries. */
	readonly token: string;
	/** The six-digit code a person may type on another device. */
	readonly code: string;
	/** SHA-256 of {@link MagicLinkSecrets.token}: what is stored and looked up by. */
	readonly tokenDigest: string;
	/** Password hash of {@link MagicLinkSecrets.code}. */
	readonly codeHash: string;
}

/**
 * Makes a link's secrets and checks them: a 256-bit token (stored as its SHA-256 digest, looked up by it) and a
 * six-digit code (stored as a password hash, since six digits are cheap to try offline). Making the secrets is split
 * from making the link so a product can hash before it knows whether the account exists: an unknown email then costs
 * the same time as a known one (no account enumeration by timing).
 *
 * **How to use:** `const issuer = new MagicLinkIssuer(new BcryptPasswordHasher());`, then
 * `const secrets = await issuer.secrets();` and, when the account exists, `issuer.linkFor(secrets, { id, userId }, now)`;
 * later `links.findUsableByDigest(issuer.digestOf(token), now)` or `await issuer.codeMatches(link, typedCode)`.
 * **Where to use:** a product's magic-link request and redemption commands.
 * **Design:** SRP — secrets only (storage and email are the product's); DIP — the hasher is injected; OCP — the
 * lifetime is an option.
 */
export class MagicLinkIssuer {
	/**
	 * Keeps the hasher and the link lifetime.
	 *
	 * **How to use:** `new MagicLinkIssuer(hasher, ttlMs)`.
	 * **Where to use:** once, where the product binds its identity services.
	 * **Design:** DIP — the hasher is a port.
	 */
	public constructor(
		private readonly _hasher: PasswordHasher,
		private readonly _ttlMs: number = DEFAULT_MAGIC_LINK_TTL_MS,
	) {}

	/**
	 * How long a link from this issuer works, in milliseconds (the email states it).
	 *
	 * **How to use:** `Math.round(issuer.ttlMs / 60_000)` minutes.
	 * **Where to use:** the sign-in email.
	 * **Design:** Encapsulation — read-only.
	 */
	public get ttlMs(): number {
		return this._ttlMs;
	}

	/**
	 * Fresh secrets and their stored forms (the code is hashed here, the slow step).
	 *
	 * **How to use:** `const secrets = await issuer.secrets();` before looking the account up.
	 * **Where to use:** requesting a link.
	 * **Design:** SRP — the secrets alone, so their cost does not depend on the account.
	 */
	public async secrets(): Promise<MagicLinkSecrets> {
		const token: string = randomToken();
		const code: string = numericCode(MAGIC_LINK_CODE_LENGTH);
		return { token, code, tokenDigest: tokenDigest(token), codeHash: await this._hasher.hash(code) };
	}

	/**
	 * The link that stores `secrets` for `owner`, valid for this issuer's lifetime from `now`.
	 *
	 * **How to use:** `await links.add(issuer.linkFor(secrets, { id: ids.next(), userId }, now));`.
	 * **Where to use:** requesting a link, once the account is known.
	 * **Design:** Factory — a stored link always matches the secrets that are emailed.
	 */
	public linkFor(secrets: MagicLinkSecrets, owner: { readonly id: string; readonly userId: string }, now: number): MagicLink {
		return MagicLink.issue({ ...owner, tokenDigest: secrets.tokenDigest, codeHash: secrets.codeHash }, now, this._ttlMs);
	}

	/**
	 * The digest a presented token is looked up by.
	 *
	 * **How to use:** `links.findUsableByDigest(issuer.digestOf(token), now)`.
	 * **Where to use:** redeeming a link.
	 * **Design:** SRP — the one digest rule shared with {@link MagicLinkIssuer.secrets}.
	 */
	public digestOf(token: string): string {
		return tokenDigest(token);
	}

	/**
	 * Whether `code` is the link's code.
	 *
	 * **How to use:** `if (!(await issuer.codeMatches(link, code))) await links.recordFailedCode(link.id, now);`.
	 * **Where to use:** redeeming by code.
	 * **Design:** DIP — the comparison is the hasher's (constant-time).
	 */
	public codeMatches(link: MagicLink, code: string): Promise<boolean> {
		return this._hasher.verify(code, link.snapshot.codeHash);
	}
}
