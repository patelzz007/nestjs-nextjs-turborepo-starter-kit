/** Milliseconds in a minute. */
const MS_PER_MINUTE = 60_000;

/** Minutes a magic link works by default: long enough to open an inbox, short enough to limit a forwarded email. */
const DEFAULT_MAGIC_LINK_TTL_MINUTES = 15;

/** How long a magic link works by default, in milliseconds. */
export const DEFAULT_MAGIC_LINK_TTL_MS = DEFAULT_MAGIC_LINK_TTL_MINUTES * MS_PER_MINUTE;

/** Wrong codes one link accepts; the last one spends the link (a six-digit code cannot be guessed in five tries). */
export const MAX_MAGIC_LINK_CODE_ATTEMPTS = 5;

/** A magic link's stored state: only digests of its secrets, never the secrets. */
export interface MagicLinkState {
	readonly id: string;
	readonly userId: string;
	/** SHA-256 of the link's token, for the indexed lookup. */
	readonly tokenDigest: string;
	/** Password hash of the typed code (a short code needs a slow hash). */
	readonly codeHash: string;
	/** Epoch milliseconds; the expiry instant itself still works. */
	readonly expiresAt: number;
	readonly usedAt: number | null;
	readonly failedCodeAttempts: number;
}

/** What a fresh link is issued from: the product's id and account, and the digests of its secrets. */
export interface MagicLinkIssue {
	readonly id: string;
	readonly userId: string;
	readonly tokenDigest: string;
	readonly codeHash: string;
}

/**
 * A stored row that cannot be a magic link (a secret's digest is missing): a bug or a bad manual edit, never a user error.
 *
 * **How to use:** catch it only in tests; in the running product it reaches the generic 500 handler.
 * **Where to use:** thrown by {@link MagicLink.rehydrate}.
 * **Design:** Inheritance — an `Error` with the row id; SRP — one failure.
 */
export class CorruptMagicLinkError extends Error {
	/**
	 * Names the row.
	 *
	 * **How to use:** thrown by {@link MagicLink.rehydrate}; let it reach the product's error handler (it is a bug).
	 * **Where to use:** never constructed by a product.
	 * **Design:** SRP — one failure, carrying the row id.
	 */
	public constructor(public readonly linkId: string) {
		super(`magic link ${linkId} has no token digest or code hash`);
		this.name = "CorruptMagicLinkError";
	}
}

/**
 * One single-use sign-in link of an account. It is usable while unused, unexpired and not spent by wrong codes;
 * consuming it is a compare-and-set in storage (`usedAt IS NULL`), so of two requests presenting it only one signs in.
 *
 * **How to use:** `MagicLink.issue(input, now)` (through {@link MagicLinkIssuer}), store `snapshot`; later
 * `MagicLink.rehydrate(row)`, `if (link.tryConsume(now)) await links.saveConsumed(link)`.
 * **Where to use:** a product's magic-link request and redemption commands.
 * **Design:** Encapsulation — the state changes only through its rules; SRP — the link's lifecycle only (lookup,
 * hashing and sending are elsewhere); a refusal is a `false`, so the product throws its own error.
 */
export class MagicLink {
	/**
	 * Keeps the state.
	 *
	 * **Design:** Encapsulation — private; {@link MagicLink.issue} and {@link MagicLink.rehydrate} are the ways in.
	 */
	private constructor(private _state: MagicLinkState) {}

	/**
	 * A fresh link, valid for `ttlMs` from `now`.
	 *
	 * **How to use:** `MagicLink.issue({ id, userId, tokenDigest, codeHash }, now)`.
	 * **Where to use:** {@link MagicLinkIssuer}; directly only when the product hashes the secrets itself.
	 * **Design:** Factory method — a new link always starts unused with no failed codes.
	 */
	public static issue(input: MagicLinkIssue, now: number, ttlMs: number = DEFAULT_MAGIC_LINK_TTL_MS): MagicLink {
		return new MagicLink({ ...input, expiresAt: now + ttlMs, usedAt: null, failedCodeAttempts: 0 });
	}

	/**
	 * A stored link; throws {@link CorruptMagicLinkError} when a secret's digest is missing.
	 *
	 * **How to use:** `MagicLink.rehydrate(rowToState(row))` in the product's repository.
	 * **Where to use:** repositories only.
	 * **Design:** Factory method — guards the invariant every stored link must hold.
	 */
	public static rehydrate(state: MagicLinkState): MagicLink {
		if (state.tokenDigest.length === 0 || state.codeHash.length === 0) {
			throw new CorruptMagicLinkError(state.id);
		}
		return new MagicLink(state);
	}

	/**
	 * The row id.
	 *
	 * **How to use:** `link.id`.
	 * **Where to use:** repositories and logs.
	 * **Design:** Encapsulation — read-only.
	 */
	public get id(): string {
		return this._state.id;
	}

	/**
	 * The account the link signs in.
	 *
	 * **How to use:** `link.userId`.
	 * **Where to use:** loading the account after a redemption.
	 * **Design:** Encapsulation — read-only.
	 */
	public get userId(): string {
		return this._state.userId;
	}

	/**
	 * The state to store.
	 *
	 * **How to use:** `link.snapshot`.
	 * **Where to use:** repositories.
	 * **Design:** Encapsulation — an immutable copy of the state.
	 */
	public get snapshot(): MagicLinkState {
		return this._state;
	}

	/**
	 * Usable at `now`: unused, not expired, and not spent by wrong codes.
	 *
	 * **How to use:** `link.isUsableAt(now)`.
	 * **Where to use:** before checking a typed code, and inside {@link MagicLink.tryConsume}.
	 * **Design:** SRP — one rule, used everywhere a link is accepted.
	 */
	public isUsableAt(now: number): boolean {
		return this._state.usedAt === null && this._state.expiresAt >= now && this._state.failedCodeAttempts < MAX_MAGIC_LINK_CODE_ATTEMPTS;
	}

	/**
	 * Marks the link used when it is usable; `false` (and no change) otherwise. Storage re-checks `usedAt IS NULL`.
	 *
	 * **How to use:** `if (!link.tryConsume(now)) throw new LinkInvalidError();`.
	 * **Where to use:** redeeming the link or its code.
	 * **Design:** Encapsulation — the only way `usedAt` is set; the refusal stays the product's.
	 */
	public tryConsume(now: number): boolean {
		if (!this.isUsableAt(now)) {
			return false;
		}
		this._state = { ...this._state, usedAt: now };
		return true;
	}

	/**
	 * Whether `failedCodeAttempts` wrong codes (as counted by storage) spend the link.
	 *
	 * **How to use:** `if (link.isSpentBy(await links.recordFailedCode(link.id, now))) …`.
	 * **Where to use:** after counting a wrong code.
	 * **Design:** SRP — the attempt limit in one place.
	 */
	public static isSpentBy(failedCodeAttempts: number): boolean {
		return failedCodeAttempts >= MAX_MAGIC_LINK_CODE_ATTEMPTS;
	}
}
