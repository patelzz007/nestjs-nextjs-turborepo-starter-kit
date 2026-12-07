// @kit/fcm — Firebase Cloud Messaging HTTP v1 in Effect with a Promise façade: the service-account access tokens, the
// send operation with every documented field, and an Android `PlatformPushSender` for `@kit/push`. Server-only; no
// Firebase Admin SDK.

export { FcmApi, type FcmProgram } from "./fcm-api";
export { FcmClient } from "./fcm-client";
export {
	FCM_BASE_URL,
	FCM_SCOPE,
	fcmEndpoint,
	FcmOptionsSchema,
	GOOGLE_TOKEN_URL,
	GoogleServiceAccountSchema,
	serviceAccountOf,
	type FcmOptions,
	type FcmOptionsInput,
	type GoogleServiceAccount,
} from "./fcm-options";
export { FcmPushSender, fcmSendOutcomeOf, fcmTargetOf, type FcmPushSenderOptions, type FcmTarget } from "./fcm-push.sender";
export { FcmMessageSchema, FcmSentSchema, type FcmMessage, type FcmSent } from "./fcm-schemas";
export { GoogleAccessTokens } from "./google-access-tokens";
