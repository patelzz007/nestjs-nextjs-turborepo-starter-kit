// ============================================
// @workspace/api-client — core entry (".")
// ============================================
// The platform-neutral API client shared by the Next apps and the mobile app:
// the router built from the @workspace/shared contracts, fetch with zod
// validation of inputs and responses, the error envelope mapping, and the two
// session transports (cookie for browsers, body tokens for mobile, ADR 029).
// No next, react, react-dom, DOM-only or Node imports (lint-enforced); the
// React bindings live in the "./react" entry.
//
// The product-free engine — refresh cooldown and single flight, the
// transient-failure breaker, the token store port, response contract
// parsing — is `@kit/api-client` (plan 5.1). It is NOT re-exported here:
// callers import it from the kit (no re-export shims, recipe 8.C step 9).
//
// Design: Facade — one entry for this product's client; DIP — built on the
// kit's abstractions rather than its own copies.

export { BodyTokenPairSchema, BodyTokenRefreshResponseSchema, type BodyTokenPair } from "./body-token-contract";
export { CAPABILITY_REFUSAL_CODES, isCapabilityRefusal } from "./capability-refusal";
export {
	ApiClientConfigSchema,
	ApiClientHeadersSchema,
	ApiClientTransportSchema,
	CookieTransportSchema,
	createApiClientContext,
	InvalidApiClientConfigError,
	TokenTransportSchema,
	type ApiClientConfig,
	type ApiClientConfigIssue,
	type CookieTransport,
	type TokenTransport,
} from "./config";
export {
	ApiError,
	ApiErrorSchema,
	HTTP_NOT_FOUND_STATUS,
	HTTP_UPGRADE_REQUIRED_STATUS,
	isDeadSessionError,
	isNotFoundError,
	readErrorPayload,
	SessionRefreshUnavailableError,
	UpgradeRequiredError,
	type ApiErrorBody,
	type ApiErrorExtras,
	type ApiErrorPayload,
} from "./errors";
export { describeWait, isRateLimitError, rateLimitMessage, rateLimitRetryAfterSeconds } from "./rate-limit";
export {
	AUTHORIZATION_HEADER,
	buildUrl,
	HttpMethodSchema,
	HTTP_FORBIDDEN_STATUS,
	HTTP_UNAUTHORIZED_STATUS,
	AbortErrorSchema,
	mergeProcedureHeaders,
	mutationIntentHeaders,
	NO_HTTP_RESPONSE_STATUS,
	REQUEST_ABORTED_ERROR,
	type HttpMethod,
} from "./http";
export {
	FILE_READY_INITIAL_DELAY_MS,
	FILE_READY_MAX_DELAY_MS,
	FILE_READY_TIMEOUT_MS,
	FileProcessingError,
	FileWaitAbortedError,
	pollWithBackoff,
	waitForFileReady,
	type FileProcessingFailureKind,
	type FileStatusReader,
	type PollingOptions,
	type PollVerdict,
	type WaitForFileReadyOptions,
} from "./file-readiness";
export {
	createApiRequestContext,
	createCaller,
	createMutationCaller,
	createQueryCaller,
	createUncheckedApiRequestContext,
	fetchBodyTokenLifecycleMutation,
	fetchMutation,
	fetchMutationOrThrow,
	fetchMutationUnchecked,
	fetchQuery,
	fetchQueryOrThrow,
	TokenTransportRequiredError,
	withSessionRefresh,
	type ApiFailure,
	type ApiRequestContext,
	type ApiResponse,
	type ApiResponseKind,
	type ApiSuccess,
	type CallerTree,
	type CallerTreeBranch,
	type MutationCaller,
	type OnRefresh,
	type OnUnauthorized,
	type ProcedureCallOptions,
	type QueryCaller,
	type UncheckedApiRequestContext,
} from "./request";
export {
	apiRouter,
	assertCompleteRouterTree,
	defineMutation,
	defineQuery,
	eachRouterEntry,
	isErasedProcedureDef,
	isRouterSubtree,
	GITHUB_PULL_REQUESTS_QUERY_ROOT,
	githubPullRequestScopeKey,
	githubPullRequestsRootKey,
	githubLiveUpdatesKey,
	mapRouterTree,
	resolveRequest,
	type AdminTenantScope,
	type ApiQueryKey,
	type ApiRouter,
	type ErasedMutationDef,
	type ErasedProcedureDef,
	type ErasedQueryDef,
	type GithubPullRequestScope,
	type GithubRepositoryScope,
	type MappedRouterTree,
	type MutationDef,
	type TenantScope,
	type ProcedureDef,
	type QueryDef,
	type ResolvedRequest,
	type ResolveRequestOptions,
	type RouterTree,
	type RouterTreeMapper,
	type RouterTreeValue,
	type ScopedQueryDef,
} from "./router";
export {
	createPosCaller,
	createPosRequestContext,
	POS_API_KEY_HEADER,
	POS_TERMINAL_ID_HEADER,
	posCredentialHeaders,
	posRouter,
	type PosCaller,
	type PosTerminalCredentials,
} from "./pos";
export { TokenProviderSchema, type TokenProvider } from "./token-provider";
export type { AnonymousTokenRequestTransport, CookieRequestTransport, OnSessionExpired, RequestTransport, TokenRequestTransport } from "./transport";
