// ============================================
// lib/api/api-request.ts - the request core, re-exported from @workspace/api-client
// ============================================
// The platform-neutral request core (procedure callers, fetch + zod
// validation, the error envelope mapping, the 401 pipeline) lives in
// `@workspace/api-client`, shared with the mobile app. This module is the
// stable `@workspace/client/lib/api/api-request` entry the web apps already
// import; it adds nothing of its own. The product-free engine (refresh
// cooldown, `RefreshResult`, the breaker, contract parsing) is NOT here:
// import it from `@kit/api-client` (plan 5.1).

export {
	ApiError,
	ApiErrorSchema,
	buildUrl,
	createApiRequestContext,
	createCaller,
	createMutationCaller,
	createQueryCaller,
	createUncheckedApiRequestContext,
	fetchMutation,
	fetchMutationOrThrow,
	fetchMutationUnchecked,
	fetchQuery,
	fetchQueryOrThrow,
	HttpMethodSchema,
	isDeadSessionError,
	isNotFoundError,
	mergeProcedureHeaders,
	mutationIntentHeaders,
	NO_HTTP_RESPONSE_STATUS,
	readErrorPayload,
	REQUEST_ABORTED_ERROR,
	SessionRefreshUnavailableError,
	UpgradeRequiredError,
	withSessionRefresh,
	type ApiErrorBody,
	type ApiErrorExtras,
	type ApiErrorPayload,
	type ApiFailure,
	type ApiRequestContext,
	type ApiResponse,
	type ApiResponseKind,
	type ApiSuccess,
	type CallerTree,
	type CallerTreeBranch,
	type HttpMethod,
	type MutationCaller,
	type OnRefresh,
	type OnUnauthorized,
	type ProcedureCallOptions,
	type QueryCaller,
	type UncheckedApiRequestContext,
} from "@workspace/api-client";
