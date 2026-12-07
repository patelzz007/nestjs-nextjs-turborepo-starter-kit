// ============================================
// platform/infrastructure/storage/factory/local-storage-binding.ts — the API's answers to `@kit/storage/local`
// ============================================
// The kit's local-disk driver signs its own upload / download tokens; these are the parts only this API knows: where
// the files live on disk, the transfer endpoints' URLs (`/files/local-download`, `/files/:id/local-upload`,
// `/files/:id[/variants/:variant]/local-public`) and the document types a local upload admits.
//
// Design: Adapter (the API's config and routes, shaped as the kit's `LocalStorageRoutes` port — DIP).

import { join } from "node:path";

import type { LocalObjectStorageOptions, LocalStorageRoutes, LocalTransferTokenService } from "@kit/storage/local";
import { apiPath, DocumentMimeTypeSchema } from "@workspace/shared";

import type { TypedConfigService } from "../../../../config/typed-config.service";

/** Directory (under the API's working directory) that holds every local container. */
export const LOCAL_STORAGE_ROOT: string = join(process.cwd(), ".object-storage");

/**
 * The API's local transfer routes, at its public address (`API_PUBLIC_URL`, or `HOST:PORT`).
 *
 * **How to use:** `routes: apiLocalStorageRoutes(config)` in the local adapter's options.
 * **Where to use:** {@link localObjectStorageOptions} only.
 * **Design:** Adapter (config → the kit's routes port). Public assets are a path without the address: the address
 * clients reach the API at is added when served (`PublicUrlResolver`), so a picture saved on one network still shows
 * on another.
 */
export function apiLocalStorageRoutes(config: Pick<TypedConfigService, "http">): LocalStorageRoutes {
	const filesPath: string = apiPath("/files");
	return {
		downloadEndpoint: (): string => `${config.http.publicUrl}${filesPath}/local-download`,
		uploadEndpoint: (fileId: string): string => `${config.http.publicUrl}${filesPath}/${encodeURIComponent(fileId)}/local-upload`,
		publicAssetPath: (fileId: string, variant: string | undefined): string =>
			`${filesPath}/${encodeURIComponent(fileId)}${variant === undefined ? "" : `/variants/${variant}`}/local-public`,
	};
}

/**
 * A local upload admits only the API's document types (the port itself carries any media type).
 *
 * **How to use:** `admitUploadMimeType: admitLocalUploadMimeType`.
 * **Where to use:** {@link localObjectStorageOptions} only.
 * **Design:** Strategy (the product's admission rule, injected into the kit adapter).
 */
export function admitLocalUploadMimeType(mimeType: string): string {
	return DocumentMimeTypeSchema.parse(mimeType);
}

/**
 * Everything the kit's `LocalObjectStorageAdapter` needs from this API.
 *
 * **How to use:** `new LocalObjectStorageAdapter(localObjectStorageOptions(config, tokens))`.
 * **Where to use:** the storage adapter factory (STORAGE_PROVIDER=local) and the stored-file seed.
 * **Design:** Factory function (one place composes the binding — SRP).
 */
export function localObjectStorageOptions(
	config: Pick<TypedConfigService, "http">,
	tokens: LocalTransferTokenService,
	root: string = LOCAL_STORAGE_ROOT,
): LocalObjectStorageOptions {
	return { root, tokens, routes: apiLocalStorageRoutes(config), admitUploadMimeType: admitLocalUploadMimeType };
}
