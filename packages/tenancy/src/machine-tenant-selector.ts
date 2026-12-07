// ============================================
// machine-tenant-selector.ts — a machine credential may not pick a second tenant
// ============================================
// Design: a pure guard function; the request parts are parsed with zod (a non-object part selects nothing), never
// inspected with runtime type checks.

import { ValidationError } from "@kit/core";
import { z } from "zod";

/** The fields that would select a tenant. One list, checked the same way in the path, the query and the body. */
const TenantSelectorSchema = z.looseObject({
	tenantId: z.string().optional(),
	tenantSlug: z.string().optional(),
});

/** A part that is not an object (no body, a raw text body) selects nothing. */
const RequestSelectorsSchema = z.object({
	params: TenantSelectorSchema.catch({}),
	query: TenantSelectorSchema.catch({}),
	body: TenantSelectorSchema.catch({}),
});

/** The parts of an HTTP request a tenant could be selected in. */
export interface SelectorRequestParts<TParams, TQuery, TBody> {
	readonly params: TParams;
	readonly query: TQuery;
	readonly body: TBody;
}

/**
 * A machine credential (an API key) already names its tenant. A slug or tenant id in the path, the query or the body
 * is a second selector and is rejected with 400. An informational header is not one: nothing reads it.
 *
 * **How to use:** `rejectMachineTenantSelector({ params: request.params, query: request.query, body: request.body })`.
 * **Where to use:** the API-key guard, after the key resolved its tenant.
 * **Design:** pure guard (security control: no tenant confusion for machine callers).
 */
export function rejectMachineTenantSelector<TParams, TQuery, TBody>(request: SelectorRequestParts<TParams, TQuery, TBody>): void {
	const { params, query, body } = RequestSelectorsSchema.parse(request);
	if ([params, query, body].some((part): boolean => part.tenantId !== undefined || part.tenantSlug !== undefined)) {
		throw new ValidationError({
			code: "TENANT_SELECTOR_NOT_ALLOWED",
			message: "A machine credential names its tenant. Do not also send a tenant slug or tenant id.",
		});
	}
}
