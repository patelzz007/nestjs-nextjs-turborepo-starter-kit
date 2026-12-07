/**
 * Slack added to the access-token lifetime when looking back for revoked sessions: covers clock skew between
 * instances and the database, so a token signed just before its session was revoked never outlives the window.
 */
export const REVOKED_SESSION_LOOKBACK_MARGIN_MS = 60_000;

/** An account's revocation state, as an access-token check reads it (cache it per user; drop it on every revocation). */
export interface AccountTokenState {
	/** Bumped by a password change or "sign out everywhere": every older token is refused. */
	readonly tokenVersion: number;
	readonly isActive: boolean;
	readonly isDeleted: boolean;
	/** Device sessions revoked recently enough that one of their access tokens may still be unexpired. */
	readonly revokedSessionIds: ReadonlySet<string>;
}

/** What an access token claims about its session. */
export interface AccessTokenSessionClaims {
	readonly tokenVersion: number;
	/** The device session (refresh-token row) id; absent on tokens minted without one (impersonation, older tokens). */
	readonly sessionId?: string | undefined;
}

/** Why an otherwise valid access token is refused, or `valid`. */
export type TokenRevocationVerdict = "valid" | "account-deleted" | "account-inactive" | "token-version-mismatch" | "session-revoked";

/**
 * Whether a signature-valid access token is still good for its account: a deleted or inactive account, a stale token
 * version or a revoked device session refuses it. Checked in that order, so the most fundamental reason is answered.
 *
 * **How to use:** `const verdict = tokenRevocationOf(state, { tokenVersion: claims.tokenVersion, sessionId: claims.sid });`.
 * **Where to use:** the access-token guard, after the signature check, on every authenticated request.
 * **Design:** SRP — one decision, pure; the product maps each verdict to its own error.
 */
export function tokenRevocationOf(state: AccountTokenState, claims: AccessTokenSessionClaims): TokenRevocationVerdict {
	if (state.isDeleted) {
		return "account-deleted";
	}
	if (!state.isActive) {
		return "account-inactive";
	}
	if (state.tokenVersion !== claims.tokenVersion) {
		return "token-version-mismatch";
	}
	return claims.sessionId !== undefined && state.revokedSessionIds.has(claims.sessionId) ? "session-revoked" : "valid";
}

/**
 * How far back a revoked session can still have an unexpired access token: the access lifetime plus a margin.
 *
 * **How to use:** `revokedSince = now - revokedSessionLookbackMs(expiryToMilliseconds(config.accessExpiry))`.
 * **Where to use:** loading {@link AccountTokenState.revokedSessionIds}.
 * **Design:** SRP — one window rule.
 */
export function revokedSessionLookbackMs(accessTokenLifetimeMs: number, marginMs: number = REVOKED_SESSION_LOOKBACK_MARGIN_MS): number {
	return accessTokenLifetimeMs + marginMs;
}
