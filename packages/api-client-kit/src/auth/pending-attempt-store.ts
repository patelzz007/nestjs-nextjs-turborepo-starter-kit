// ============================================
// auth/pending-attempt-store.ts - what a tab keeps while the person is away signing in
// ============================================
// A redirect sign-in (OAuth 2.0 / OpenID Connect, a payment page) leaves the app and comes back. What the app must
// still know when it comes back — a binding secret, why the sign-in was started — is kept in tab-scoped storage under
// the attempt's `state`, and TAKEN (read once and removed) on return, so a reload cannot complete it twice and a
// callback this tab did not start finds nothing.
//
// Design: SRP — keep, then take, one validated value per attempt; DIP — the storage is a port (`KeyValueStorage`),
// so browsers pass `sessionStorage`, tests pass a map; Generics — the attempt's shape is the caller's zod schema.

import type { z } from "zod";

/** The three storage operations the store needs — `Storage` (`sessionStorage`, `localStorage`) satisfies it. */
export interface KeyValueStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

/**
 * Keeps one pending attempt per `state` in a {@link KeyValueStorage}, validated with the caller's schema on the way
 * back (a stored value is never trusted: another script, an older build or a person may have changed it).
 *
 * **How to use:**
 * ```ts
 * const store = new PendingAttemptStore(PendingSocialAttemptSchema, "social-sign-in:", sessionStorage);
 * store.remember(state, { binding, purpose: "SIGN_IN" }); // before leaving for the provider
 * const attempt = store.take(state);                     // on the callback page; null when this tab did not start it
 * ```
 * **Where to use:** the browser half of any redirect flow that must recognise its own return.
 * **Design:** SRP and DIP as in the file header; Encapsulation — the key format is private, callers only see
 * `state`.
 */
export class PendingAttemptStore<TSchema extends z.ZodType> {
	private readonly _schema: TSchema;
	private readonly _keyPrefix: string;
	private readonly _storage: KeyValueStorage;

	/**
	 * A store of `schema`-shaped attempts under keys starting with `keyPrefix`, in `storage`.
	 *
	 * **How to use:** `new PendingAttemptStore(AttemptSchema, "my-flow:", sessionStorage)`.
	 * **Where to use:** once per flow and storage, where the flow starts and where it returns.
	 * **Design:** DIP — every collaborator is injected.
	 */
	public constructor(schema: TSchema, keyPrefix: string, storage: KeyValueStorage) {
		this._schema = schema;
		this._keyPrefix = keyPrefix;
		this._storage = storage;
	}

	/**
	 * Keeps `attempt` under `state`, replacing any earlier one with the same state.
	 *
	 * **How to use:** `store.remember(state, attempt);`.
	 * **Where to use:** right before the app navigates away.
	 * **Design:** SRP — one write; the value is stored as JSON so any storage of strings works (LSP).
	 */
	public remember(state: string, attempt: z.output<TSchema>): void {
		this._storage.setItem(this.keyOf(state), JSON.stringify(attempt));
	}

	/**
	 * The attempt kept under `state`, removed as it is read, or `null` when none is kept or the kept value is not a
	 * valid attempt (not JSON, or the wrong shape).
	 *
	 * **How to use:** `const attempt = store.take(callback.state);`.
	 * **Where to use:** the return page, once per return.
	 * **Design:** SRP — read-and-remove in one step, so no caller can forget the removal; validation at the boundary
	 * (R7).
	 */
	public take(state: string): z.output<TSchema> | null {
		const key = this.keyOf(state);
		const stored = this._storage.getItem(key);
		this._storage.removeItem(key);
		return stored === null ? null : this.parse(stored);
	}

	/**
	 * The storage key of `state`.
	 *
	 * **Design:** Encapsulation — the only place the key format is known.
	 */
	private keyOf(state: string): string {
		return `${this._keyPrefix}${state}`;
	}

	/**
	 * `text` as a valid attempt, or `null`.
	 *
	 * **Design:** SRP — the one parse of a stored value; a corrupt value is "no attempt", never an exception.
	 */
	private parse(text: string): z.output<TSchema> | null {
		try {
			const parsed = this._schema.safeParse(JSON.parse(text));
			return parsed.success ? parsed.data : null;
		} catch {
			return null;
		}
	}
}
