// A person's rights over their data: "Delete my account" (the erasure flow over @kit/personal-data's registry) and
// "Download my data" (every registered exporter, audited, as one streamed ZIP). The product supplies the store over
// its database, the account gateway, who may ask on someone's behalf, and the routes.
export { type AccountErasureRecord, type AccountErasureStore, type NewAccountErasure } from "./account-erasure-store";
export {
	ACCOUNT_ERASURE_GRACE_MS,
	AccountErasureService,
	ERASURES_PER_RUN,
	toAccountErasureResponse,
	type AccountErasureGateway,
	type AccountErasureServiceDependencies,
	type AccountErasureSubject,
	type ErasureFailureLog,
	type ErasureFailureLogFields,
	type ErasureRun,
} from "./account-erasure.service";
export {
	exportPersonalData,
	ZipPersonalDataArchive,
	type PersonalDataArchiveFile,
	type PersonalDataArchivePort,
	type PersonalDataExport,
	type PersonalDataExportAuditPort,
	type PersonalDataExportDependencies,
	type PersonalDataExportSubject,
} from "./personal-data-export";
export { accountErasureSeedRows, type AccountErasureSeedInput, type AccountErasureSeedRow } from "./seed";
export {
	ACCOUNT_ERASURE_POLICIES,
	ACCOUNT_ERASURE_WITHHELD_PRIVILEGES,
	ERASURE_DATABASE_ROLE,
	PRIVACY_OPERATIONS,
	type AccountErasurePolicy,
	type PrivacyOperationNames,
} from "./security";
