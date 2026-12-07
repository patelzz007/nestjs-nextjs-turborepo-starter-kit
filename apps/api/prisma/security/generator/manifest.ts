import {
	buildSecurityManifest as kitBuildSecurityManifest,
	renderSecurityManifest as kitRenderSecurityManifest,
	type ResolvedTenantBoundary,
	type SecurityManifest,
	type SecurityManifestInputs,
} from "@kit/rls";

import { DATABASE_ROLE_NAMES, TENANT_BOUNDARY_EXEMPT_TABLES, UNFILTERED_PRIVILEGES } from "../../../src/platform/infrastructure/database/database-security-names";
import { APP_RUNTIME_ROLE, listWithheldPrivileges } from "../withheld-privileges";
import { tenantBoundaryName, TENANT_BOUNDARY_ROLE } from "./tenant-boundary";

/**
 * `prisma/rls/manifest.json`: what a correctly secured database looks like, for the Go security doctor
 * (apps/security-doctor). The doctor reads this file and never re-declares a role, a privilege or a policy:
 * the TypeScript in prisma/security stays the only source. Written by `db:generate-security` beside the SQL,
 * committed, and compared by `db:check-security` like the SQL files. Built by `@kit/rls` from the product's names.
 */

/** Where the manifest is written (apps/api-relative). */
export const SECURITY_MANIFEST_PATH = "prisma/rls/manifest.json";

/** The login a transaction pooler connects as (docs/technical/operations/connection-pooling.md). Optional in a deployment. */
export const POOLED_LOGIN_ROLE = "app_pooled_login";

function manifestInputs(boundaries: readonly ResolvedTenantBoundary[]): SecurityManifestInputs {
	return {
		generatedBy: "apps/api/prisma/security — pnpm --filter @workspace/api db:generate-security; do not edit",
		roles: DATABASE_ROLE_NAMES,
		runtimeRole: APP_RUNTIME_ROLE,
		unfilteredPrivileges: UNFILTERED_PRIVILEGES,
		withheldPrivileges: listWithheldPrivileges(),
		boundaries,
		boundaryPolicyName: tenantBoundaryName,
		boundaryRole: TENANT_BOUNDARY_ROLE,
		tenantBoundaryExemptions: TENANT_BOUNDARY_EXEMPT_TABLES,
		pooledLoginRole: POOLED_LOGIN_ROLE,
	};
}

/** The manifest for `boundaries`, deterministic: the same input always renders the same bytes. */
export function buildSecurityManifest(boundaries: readonly ResolvedTenantBoundary[]): SecurityManifest {
	return kitBuildSecurityManifest(manifestInputs(boundaries));
}

/** The manifest as the committed file's text: two-space JSON and a final newline. */
export function renderSecurityManifest(boundaries: readonly ResolvedTenantBoundary[]): string {
	return kitRenderSecurityManifest(manifestInputs(boundaries));
}
