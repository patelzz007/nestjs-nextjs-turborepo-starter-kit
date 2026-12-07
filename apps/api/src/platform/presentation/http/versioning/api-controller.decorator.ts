// ============================================
// platform/presentation/http/versioning/api-controller.decorator.ts — a business controller, served on every API version
// ============================================
// Every API version serves every route (ADR 094): `@kit/http`'s `ApiVersioning` bound to this product's versions
// (`API_VERSIONS` from the shared contracts) and its URI prefix (`/api/v1/…`).

import { API_URI_VERSION_PREFIX, API_VERSIONS, type ApiVersion, type VersionedRoutePrefix } from "@workspace/shared";

import { ApiVersioning } from "@kit/http";

/** The API's versioning: its version list, oldest first, under `/api/`. */
export const API_VERSIONING = new ApiVersioning<ApiVersion, VersionedRoutePrefix>({ versions: API_VERSIONS, uriPrefix: API_URI_VERSION_PREFIX });

/**
 * The version a handler replaces its older namesakes from. Without it, a handler serves from the first version.
 *
 * **How to use:** `@SinceApiVersion("v2")` on the newer handler of a method and path.
 * **Where to use:** handlers of an `@ApiController` class.
 * **Design:** Facade — the product's name for the kit's bound decorator (DIP: the mechanism is the kit's).
 */
export function SinceApiVersion(version: ApiVersion): MethodDecorator {
	return API_VERSIONING.since(version);
}

/**
 * A business controller at `/api/<version>/<path>`. Each handler serves from its `@SinceApiVersion` (or the first
 * version) up to the version a newer handler of the same method and path replaces it from.
 *
 * **How to use:** `@ApiController("claims")` instead of `@Controller`.
 * **Where to use:** every business controller; unversioned ones (health, the version manifest, webhooks) keep
 * `@Controller`.
 * **Design:** Facade over the kit's `ApiVersioning.controller`, typed to this product's route prefixes.
 */
export function ApiController(path: VersionedRoutePrefix): ClassDecorator {
	return API_VERSIONING.controller(path);
}
