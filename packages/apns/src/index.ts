// @kit/apns — Apple Push Notification service over HTTP/2 with token auth: every push type and header, and an iOS
// `PlatformPushSender` for `@kit/push`. Server-only.

export {
	APNS_HOSTS,
	APNS_TOKEN_LIFETIME_MS,
	ApnsClient,
	type ApnsAnswer,
	type ApnsEnvironment,
	type ApnsJson,
	type ApnsPayload,
	type ApnsPushOptions,
	type ApnsPushType,
	type ApnsSettings,
} from "./apns-client";
export { APNS_INVALID_TOKEN_REASONS, apnsOutcomeOf, apnsPayloadOf, ApnsPushSender } from "./apns-push.sender";
