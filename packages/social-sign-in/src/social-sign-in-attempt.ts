import { randomToken, secureEquals, tokenDigest } from "@kit/encryption";

import type { SocialProvider, SocialSignInPurpose } from "./contracts/index";
import { pkcePair } from "./pkce";

/** Milliseconds in a minute. */
const MS_PER_MINUTE = 60_000;

/** Minutes a started sign-in may take: the provider's consent screen plus a password manager, not a lunch break. */
const DEFAULT_SOCIAL_SIGN_IN_TTL_MINUTES = 10;

/** How long a started sign-in can be completed by default, in milliseconds. */
export const DEFAULT_SOCIAL_SIGN_IN_TTL_MS = DEFAULT_SOCIAL_SIGN_IN_TTL_MINUTES * MS_PER_MINUTE;

/**
 * A started sign-in's secrets. `state` and `binding` leave the server once and are stored only as digests; the PKCE
 * verifier and the nonce are stored as they are (the token exchange sends the verifier, the ID token echoes the nonce),
 * and are worthless without the code and the binding.
 */
export interface SocialSignInSecrets {
	/** Goes in the authorization URL; the provider echoes it to the redirect URI. */
	readonly state: string;
	/** Stays with the page that started the sign-in; it must come back with the code (no login CSRF). */
	readonly binding: string;
	readonly stateDigest: string;
	readonly bindingDigest: string;
	readonly codeVerifier: string;
	readonly codeChallenge: string;
	readonly nonce: string;
}

/**
 * Fresh secrets for one sign-in: a 256-bit `state`, a 256-bit browser binding, a PKCE pair and a 256-bit nonce.
 *
 * **How to use:** `const secrets = socialSignInSecrets();`, then `SocialSignInAttempt.start({ …, ...secrets }, now)`.
 * **Where to use:** the product's "start social sign-in" command.
 * **Design:** SRP — randomness and digests only; storage and the URL are elsewhere.
 */
export function socialSignInSecrets(): SocialSignInSecrets {
	const state = randomToken();
	const binding = randomToken();
	const { verifier, challenge } = pkcePair();
	return { state, binding, stateDigest: tokenDigest(state), bindingDigest: tokenDigest(binding), codeVerifier: verifier, codeChallenge: challenge, nonce: randomToken() };
}

/** A sign-in attempt's stored state. */
export interface SocialSignInAttemptState {
	readonly id: string;
	readonly provider: SocialProvider;
	readonly purpose: SocialSignInPurpose;
	/** The account a `LINK` attempt links to; `null` for `SIGN_IN`. */
	readonly userId: string | null;
	readonly stateDigest: string;
	readonly bindingDigest: string;
	readonly codeVerifier: string;
	readonly nonce: string;
	/** Where the redirect URI sends the person back to (the app's callback page or the phone's deep link). */
	readonly returnUrl: string;
	readonly expiresAt: number;
	readonly usedAt: number | null;
}

/** What a new attempt is started from. */
export interface SocialSignInAttemptStart {
	readonly id: string;
	readonly provider: SocialProvider;
	readonly purpose: SocialSignInPurpose;
	readonly userId: string | null;
	readonly stateDigest: string;
	readonly bindingDigest: string;
	readonly codeVerifier: string;
	readonly nonce: string;
	readonly returnUrl: string;
}

/**
 * A stored row that cannot be an attempt (a `LINK` without its account, a `SIGN_IN` with one, a missing digest): a bug
 * or a bad manual edit, never a user error.
 *
 * **How to use:** let it reach the product's 500 handler.
 * **Where to use:** thrown by {@link SocialSignInAttempt.rehydrate} and {@link SocialSignInAttempt.start}.
 * **Design:** Inheritance — an `Error` naming the row; SRP — one failure.
 */
export class CorruptSocialSignInAttemptError extends Error {
	/**
	 * Names the row and what is wrong.
	 *
	 * **How to use:** thrown by the entity's factories.
	 * **Where to use:** never constructed by a product.
	 * **Design:** SRP — one failure.
	 */
	public constructor(
		public readonly attemptId: string,
		problem: string,
	) {
		super(`social sign-in attempt ${attemptId}: ${problem}`);
		this.name = "CorruptSocialSignInAttemptError";
	}
}

/**
 * Checks the invariants every attempt holds.
 *
 * **Design:** SRP — one guard shared by both factories (DRY).
 */
function guarded(state: SocialSignInAttemptState): SocialSignInAttemptState {
	if (state.stateDigest.length === 0 || state.bindingDigest.length === 0 || state.codeVerifier.length === 0) {
		throw new CorruptSocialSignInAttemptError(state.id, "a secret is missing");
	}
	if ((state.purpose === "LINK") !== (state.userId !== null)) {
		throw new CorruptSocialSignInAttemptError(state.id, `a ${state.purpose} attempt ${state.userId === null ? "has no" : "names an"} account`);
	}
	return state;
}

/**
 * One started social sign-in: which provider, why, the secrets that prove the code comes back to the same page, and
 * where to send the person afterwards. Usable once, for ten minutes; consuming it is a compare-and-set in storage
 * (`usedAt IS NULL`), so a replayed redirect signs in nobody.
 *
 * **How to use:** `SocialSignInAttempt.start(input, now)` and store `snapshot`; on the way back,
 * `attempts.findByStateDigest(tokenDigest(state))`, then `attempt.tryConsume(binding, now)` and
 * `attempts.saveConsumed(attempt)`.
 * **Where to use:** the product's start and callback commands.
 * **Design:** Encapsulation — state changes only through its rules; SRP — the attempt's lifecycle only; a refusal is
 * `false`, so the product throws its own error.
 */
export class SocialSignInAttempt {
	/**
	 * Keeps the state.
	 *
	 * **Design:** Encapsulation — private; the static factories are the ways in.
	 */
	private constructor(private _state: SocialSignInAttemptState) {}

	/**
	 * A new attempt, usable for `ttlMs` from `now`.
	 *
	 * **How to use:** `SocialSignInAttempt.start({ id, provider, purpose: "SIGN_IN", userId: null, returnUrl, ...secrets }, now)`.
	 * **Where to use:** the product's start command.
	 * **Design:** Factory method — a new attempt always starts unused and checked.
	 */
	public static start(input: SocialSignInAttemptStart, now: number, ttlMs: number = DEFAULT_SOCIAL_SIGN_IN_TTL_MS): SocialSignInAttempt {
		return new SocialSignInAttempt(
			guarded({
				id: input.id,
				provider: input.provider,
				purpose: input.purpose,
				userId: input.userId,
				stateDigest: input.stateDigest,
				bindingDigest: input.bindingDigest,
				codeVerifier: input.codeVerifier,
				nonce: input.nonce,
				returnUrl: input.returnUrl,
				expiresAt: now + ttlMs,
				usedAt: null,
			}),
		);
	}

	/**
	 * A stored attempt; throws {@link CorruptSocialSignInAttemptError} when it breaks an invariant.
	 *
	 * **How to use:** `SocialSignInAttempt.rehydrate(rowToState(row))`.
	 * **Where to use:** repositories only.
	 * **Design:** Factory method — guards what every stored attempt must hold.
	 */
	public static rehydrate(state: SocialSignInAttemptState): SocialSignInAttempt {
		return new SocialSignInAttempt(guarded(state));
	}

	/**
	 * The row id.
	 *
	 * **How to use:** `attempt.id`.
	 * **Where to use:** repositories and logs.
	 * **Design:** Encapsulation — read-only.
	 */
	public get id(): string {
		return this._state.id;
	}

	/**
	 * The state to store.
	 *
	 * **How to use:** `attempt.snapshot`.
	 * **Where to use:** repositories, and reading the provider, purpose, verifier and nonce.
	 * **Design:** Encapsulation — an immutable copy of the state.
	 */
	public get snapshot(): SocialSignInAttemptState {
		return this._state;
	}

	/**
	 * Unused and not expired at `now`.
	 *
	 * **How to use:** `attempt.isUsableAt(now)`.
	 * **Where to use:** the redirect URI (before sending the person back) and inside {@link SocialSignInAttempt.tryConsume}.
	 * **Design:** SRP — one rule.
	 */
	public isUsableAt(now: number): boolean {
		return this._state.usedAt === null && this._state.expiresAt >= now;
	}

	/**
	 * Whether `binding` is the secret the starting page was given (compared in constant time).
	 *
	 * **How to use:** `attempt.isBoundTo(binding)`.
	 * **Where to use:** inside {@link SocialSignInAttempt.tryConsume}; tests.
	 * **Design:** SRP — the login-CSRF check in one place.
	 */
	public isBoundTo(binding: string): boolean {
		return secureEquals(tokenDigest(binding), this._state.bindingDigest);
	}

	/**
	 * Marks the attempt used when it is usable and `binding` matches; `false` (and no change) otherwise. Storage re-checks
	 * `usedAt IS NULL`.
	 *
	 * **How to use:** `if (!attempt.tryConsume(binding, now)) throw new SocialSignInInvalidError();`.
	 * **Where to use:** completing a sign-in or a link.
	 * **Design:** Encapsulation — the only way `usedAt` is set.
	 */
	public tryConsume(binding: string, now: number): boolean {
		if (!this.isUsableAt(now) || !this.isBoundTo(binding)) {
			return false;
		}
		this._state = { ...this._state, usedAt: now };
		return true;
	}
}
