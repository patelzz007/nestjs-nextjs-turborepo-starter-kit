// @kit/auth-session — the session layer's building blocks: typed JWT signing and verification (one codec per token
// kind), the revocation verdict of an access token, and token-lifetime parsing. Server-only. One-time secrets and
// refresh-token digests are `@kit/encryption`'s; the session store stays in the product.

export { expiryToMilliseconds, expiryToSeconds } from "./expiry";
export { JwtCodec, SIGNATURE_OR_FORMAT_FAILED, type JwtClaims, type JwtClaimValue, type JwtVerification } from "./jwt-codec";
export {
	REVOKED_SESSION_LOOKBACK_MARGIN_MS,
	revokedSessionLookbackMs,
	tokenRevocationOf,
	type AccessTokenSessionClaims,
	type AccountTokenState,
	type TokenRevocationVerdict,
} from "./token-revocation";
