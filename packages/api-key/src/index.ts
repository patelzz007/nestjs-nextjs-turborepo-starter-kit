// API keys for machine callers: issuing a key (shown once, stored as a SHA-256 hash with a display prefix), reading
// the key a request presents, and authenticating it against the product's verifiers and the route's allowed scopes.
// What a key is bound to (tenant, store, terminal), how it is stored and the HTTP answers stay in the product.
export { authenticateApiKey, type ApiKeyAuthentication, type ApiKeyContext, type ApiKeyVerifier } from "./authenticator";
export { API_KEY_SECRET_BYTES, hashApiKey, issueApiKey, randomApiKeySecret, type ApiKeyFormat, type IssuedApiKey } from "./credentials";
export { extractApiKey, firstHeaderValue, isJwtShapedToken, type ApiKeyHeaders, type HeaderValue } from "./presented-key";
