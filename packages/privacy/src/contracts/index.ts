// Zod schemas only: no Node, NestJS or framework code, so web and mobile can import this entry (R8).
// The routes and the API contract leaves that use them stay in the product (`@workspace/shared`), which picks the paths.
export {
	ACCOUNT_ERASURE_GRACE_DAYS,
	ACCOUNT_ERASURE_REASON_MAX_LENGTH,
	ACCOUNT_ERASURE_REASON_MIN_LENGTH,
	AccountErasureResponseSchema,
	AccountErasureStatusSchema,
	AccountErasureUserParamsSchema,
	OwnAccountErasureResponseSchema,
	RequestAccountErasureBySupportSchema,
	RequestOwnAccountErasureSchema,
	type AccountErasureResponse,
	type AccountErasureStatus,
	type OwnAccountErasureResponse,
	type RequestAccountErasureBySupport,
	type RequestOwnAccountErasure,
} from "./account-erasure";
export {
	PERSONAL_DATA_EXPORT_CONTENT_TYPE,
	PERSONAL_DATA_EXPORT_FORMAT_VERSION,
	PersonalDataManifestSchema,
	PersonalDataSectionNameSchema,
	type PersonalDataManifest,
	type PersonalDataSectionName,
} from "./personal-data";
