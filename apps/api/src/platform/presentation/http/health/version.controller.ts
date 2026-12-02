import { Controller, Get } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import {
	API_DEPRECATED_VERSIONS,
	API_VERSION,
	API_VERSION_PREFIX,
	API_VERSIONS,
	ApiVersionManifestSchema,
	apiDocsPath,
	type ApiVersion,
	type ApiVersionManifest,
	type DeprecatedApiVersion,
} from "@workspace/shared";

import { ZodRawResponse } from "../validation/decorators/zod-response.decorators";
import { Public } from "../security/decorators/public.decorator";

/**
 * The version manifest, given the versions currently deprecated (`API_DEPRECATED_VERSIONS` in production; empty
 * until a major is retired, so this takes the list rather than reading the constant).
 */
export function buildVersionManifest(deprecated: readonly DeprecatedApiVersion[]): ApiVersionManifest {
	const sunsets: ReadonlyMap<ApiVersion, Pick<DeprecatedApiVersion, "sunsetAt">> = new Map(deprecated.map(({ version, sunsetAt }) => [version, { sunsetAt }]));
	return {
		current: API_VERSION,
		default: API_VERSION,
		// A deprecated version carries its sunset date; every other one is just its name.
		supported: API_VERSIONS.map((version: ApiVersion) => ({ version, ...sunsets.get(version) })),
		docs: apiDocsPath(),
		prefix: API_VERSION_PREFIX,
	};
}

/**
 * `GET /version` — machine-readable API version manifest. UNVERSIONED by
 * design: it is the thing clients use to FIND the current version during
 * negotiation (a client pinned to an old major hits a 404 and reads this to
 * learn the new prefix), so it must never move when a major bumps — like
 * `/health`, it lives at the root without `apiPath()`.
 *
 * Returns the current version, every served version (with the sunset date of a
 * deprecated one), and the docs/prefix locations so a client can switch its
 * pinned version without hardcoding anything.
 *
 * Sent RAW — no `{ success, data, meta }` envelope (`@ZodRawResponse`): its
 * consumer is the client transport's 404 negotiation (`loadVersionManifest`
 * in `packages/client`), which parses the body with `ApiVersionManifestSchema`.
 */
@ApiTags("System")
@Controller("version")
export class VersionController {
	@Public()
	@Get()
	@ApiOperation({ summary: "API version manifest (current, supported, docs)" })
	@ZodRawResponse(ApiVersionManifestSchema, { description: "Version negotiation manifest" })
	public getVersion(): ApiVersionManifest {
		return buildVersionManifest(API_DEPRECATED_VERSIONS);
	}
}
