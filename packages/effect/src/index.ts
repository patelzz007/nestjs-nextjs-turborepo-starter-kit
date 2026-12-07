// @kit/effect — Effect at the vendor edge (ADR "Effect at the vendor edge", decisions E1/E2).
//
// The small shared layer every vendor kit (payments, email, SMS, push, social sign-in, GitHub) builds on: the tagged
// vendor errors and their one mapping to a `DomainError`, the call policy (time limit + retries), the JSON call helper
// over Effect's HTTP client, the vendor HTTP layer, and the façade runtime that turns programs into Promises.
// Test helpers live in `@kit/effect/testing`.

export { FacadeDefect, FacadeRuntime } from "./facade-runtime";
export { fetchLikeHttpClient, type FetchLike, type FetchLikeRequest, type FetchLikeResponse } from "./fetch-like-http-client";
export { errorForStatus, MAX_REASON_LENGTH, retryAfterMs, sendJson, sendText, sendWithoutBody, withJsonBody, withQuery, type JsonBody, type QueryValue } from "./send-json";
export { toVendorCallFailure, VENDOR_CALL_FAILURE_CODES, VendorCallFailure, type VendorCallFailureCode } from "./vendor-call-failure";
export {
	DEFAULT_VENDOR_RETRY_ATTEMPTS,
	DEFAULT_VENDOR_RETRY_BASE_DELAY_MS,
	DEFAULT_VENDOR_TIMEOUT_MS,
	VendorCallOptionsSchema,
	VendorRetryOptionsSchema,
	type VendorCallOptions,
	type VendorCallOptionsInput,
} from "./vendor-call-options";
export {
	isRetryableVendorError,
	VendorRateLimitedError,
	VendorRejectedError,
	VendorResponseInvalidError,
	VendorServerError,
	VendorTimeoutError,
	VendorTransportError,
	type VendorCallContext,
	type VendorCallError,
} from "./vendor-errors";
export { VendorApi } from "./vendor-api";
export { VendorFacade } from "./vendor-facade";
export { forVendor, vendorHttpClientLayer, type VendorEndpoint } from "./vendor-http-client";
export { withVendorPolicy } from "./vendor-policy";
