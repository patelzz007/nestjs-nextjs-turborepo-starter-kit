// ============================================
// @kit/api-client — core entry (".")
// ============================================
// The product-free engine of an API client: when a session refresh runs (cooldown, single flight), how a dead API is
// detected (the transient-failure breaker), where tokens are kept (the token store port), and how a response body is
// checked against its contract. Runtime-neutral — browsers, React Native and Node servers — so nothing here touches
// `window`, storage, Node built-ins or a framework. A product composes these with its own router, transport and
// endpoints.
//
// Design: Facade — one entry for the engine; ISP — the sign-in helpers (`./auth`) and the browser passkey ceremony
// (`./passkeys`) are separate entries, so a client that needs neither never loads them.

export {
	ApiResponseContractError,
	MAX_RESPONSE_CONTRACT_ISSUES,
	parseResponseContract,
	parseResponseText,
	type ApiResponseContractIssue,
	type ResponseContractSource,
} from "./response-contract";
export { createRefreshCooldown, createSingleFlightRefresh, REFRESH_TRANSIENT_COOLDOWN_MS, RefreshResultSchema, type RefreshCall, type RefreshResult } from "./refresh-policy";
export { TOKEN_PROVIDER_SHAPE_MESSAGE, tokenProviderSchema, type TokenProvider } from "./token-store";
export { createTransientFailureBreaker, type TransientFailureBreaker, type TransientFailureBreakerOptions } from "./transient-failure-breaker";
