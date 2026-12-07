// @kit/outbound-guard — call a URL a user typed without letting it reach the server's own network (SSRF): the URL and
// address policy, a DNS lookup that refuses rebinding, and a POST client that never throws.
export {
	createGuardedLookup,
	GuardedHttpClient,
	lookupHostResolver,
	OutboundAddressBlockedError,
	readAnswer,
	SYSTEM_HOST_RESOLVER,
	type AnswerStream,
	type HostResolver,
	type LookupAll,
	type MonotonicClock,
	type OutboundPostRequest,
	type OutboundPostResult,
	type RequestSettled,
} from "./guarded-http-client";
export {
	checkOutboundUrl,
	HTTPS_PROTOCOL,
	isAllowedOutboundAddress,
	type OutboundRefusalReason,
	type OutboundTargetPolicy,
	type OutboundUrlCheck,
} from "./outbound-target-policy";
