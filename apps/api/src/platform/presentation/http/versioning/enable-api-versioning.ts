import type { INestApplication } from "@nestjs/common";

import { API_VERSIONING } from "./api-controller.decorator";

/**
 * Serves every `@ApiController` route at its versions' literal paths (`/api/v1/…`, `/api/v2/…`), the version between
 * `api/` and the controller path. A controller without versions (health, the version manifest, the email webhook)
 * keeps its own path.
 *
 * **How to use:** `enableApiVersioning(app)` before `init()`.
 * **Where to use:** every app (and e2e test app) that mounts business controllers.
 * **Design:** Facade over `@kit/http`'s `ApiVersioning.enable`, bound to this product's versions.
 */
export function enableApiVersioning(app: INestApplication): void {
	API_VERSIONING.enable(app);
}
