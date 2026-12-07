// @kit/identity — who is calling and how they proved it, framework-free: the credential readers (first header value,
// Bearer token, explicit credentials, request origin), the client-type resolver, the request principal and its fixed
// precedence, client info and device labels, route allowlists, and tracked security flows. The NestJS guards built on
// them are in `./nest`. The token service, cookie names, the principal's fields and the database scope stay in the
// product.

export { clientInfoOf, deviceLabel, type ClientInfoSource, type RequestClientInfo } from "./client-info";
export { ClientTypeResolver, type ClientTypeResolverOptions, type ClientTypeSource } from "./client-type";
export { BEARER_PREFIX, carriesExplicitCredential, firstHeaderValue, readBearerToken, requestOrigin, type HeaderSource, type RawHeaderValue } from "./credentials";
export {
	FlowTracking,
	FlowTrackingError,
	type FlowOutcome,
	type FlowRecorder,
	type FlowTrackingOptions,
	type TrackedFlowValue,
	type TrackFlowDecorator,
	type TrackFlowOptions,
} from "./flow-tracking";
export {
	principalUserId,
	resolveRequestPrincipal,
	scopeTenantId,
	type PrincipalModel,
	type RequestPrincipal,
	type RequestPrincipalDecision,
	type RequestPrincipalFacts,
} from "./principal";
export { RouteAllowlist, type RoutePredicate, type RouteSuffixRule } from "./route-allowlist";
