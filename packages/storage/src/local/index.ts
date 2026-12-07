// @kit/storage/local — object storage on the local disk for development: the adapter (both storage ports), the
// per-process transfer-token signer its URLs carry, and the path guard that keeps every object inside the root.
export {
	LOCAL_DOWNLOAD_TOKEN_PARAM,
	LOCAL_UPLOAD_KEY_FIELD,
	LOCAL_UPLOAD_TOKEN_FIELD,
	LocalObjectStorageAdapter,
	type LocalObjectStorageOptions,
	type LocalStorageRoutes,
} from "./local-object-storage.adapter";
export { assertStrictlyInsideRoot, InvalidLocalObjectPathError, resolveLocalObjectPath } from "./local-object-path";
export {
	LocalTransferTokenError,
	LocalTransferTokenService,
	type LocalDownloadTokenPayload,
	type LocalTransferTokenRejection,
	type LocalUploadTokenPayload,
} from "./local-transfer-tokens";
