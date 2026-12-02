import { ForbiddenException, UnauthorizedException } from "@nestjs/common";

import type { ActorContext } from "../../../../platform/application/actor-context";
import type { ApiKeyCapabilitiesPort } from "../../application/ports/api-key-capabilities.port";
import type { MerchantAccessGrant, MerchantAccessPort, MerchantAccessRequest, MerchantCapabilityQueryPort } from "../../../../platform/application/ports/authorization.port";
import type { TenantContextService } from "./tenant-context.service";
import type { TenantRewardAuthService } from "./tenant-reward-auth.service";

/** The answer for a caller that is neither a merchant member nor a live merchant API key. */
function merchantAuthRequired(): UnauthorizedException {
	return new UnauthorizedException({ message: "Merchant authentication required", error: "MERCHANT_AUTH_REQUIRED" });
}

/**
 * `MerchantAccessPort` over the tenant's capability check: membership
 * (uniform 404 for a non-member), then the access-control decision (role, live grant —
 * ADR 067) with its `authorize.<capability>` tenant audit row; for an API key, its
 * scope's capability table. The grant is the caller's store scope; a
 * `locationId` must be a live ACTIVE store inside it (404 / 403).
 */
export class MerchantAccessAdapter implements MerchantAccessPort, MerchantCapabilityQueryPort {
	public constructor(
		private readonly auth: Pick<TenantRewardAuthService, "resolveTenantFromSlug" | "holdsMembershipCapability" | "requireCapabilityForSlug">,
		private readonly context: Pick<TenantContextService, "assertAccessibleLocation" | "resolveBySlug">,
		private readonly apiKeys: ApiKeyCapabilitiesPort,
	) {}

	public async assertCapability(actor: ActorContext, request: MerchantAccessRequest): Promise<MerchantAccessGrant> {
		if (actor.kind === "user") {
			return this.assertMember(actor.userId, request);
		}
		if (actor.kind === "api_key") {
			return this.assertApiKey(actor, request);
		}
		throw merchantAuthRequired();
	}

	/** The same decision as {@link assertCapability} for a member or an API key, as a yes/no; not audited. */
	public async holds(actor: ActorContext, request: MerchantAccessRequest): Promise<boolean> {
		if (actor.kind === "user") {
			const resolved = await this.auth.resolveTenantFromSlug(actor.userId, request.tenantId);
			return this.auth.holdsMembershipCapability({ userId: actor.userId, tenantId: resolved.tenantId, role: resolved.membership.role }, request.capability, request.target);
		}
		if (actor.kind === "api_key" && actor.tenantId === request.tenantId) {
			return (await this.apiKeys.capabilitiesOf(actor))?.includes(request.capability) === true;
		}
		return false;
	}

	private async assertMember(userId: string, request: MerchantAccessRequest): Promise<MerchantAccessGrant> {
		const { tenantId, locationId } = request;
		await this.auth.requireCapabilityForSlug(userId, tenantId, request.capability, request.target);
		if (locationId !== undefined && locationId !== null) {
			await this.context.assertAccessibleLocation(userId, tenantId, locationId);
			return { tenantId, locationScope: "SELECTED", locationIds: [locationId] };
		}
		const resolved = await this.context.resolveBySlug(userId, tenantId);
		return { tenantId, locationScope: resolved.membership.locationScopeType, locationIds: resolved.membership.locationIds };
	}

	private async assertApiKey(actor: Extract<ActorContext, { kind: "api_key" }>, request: MerchantAccessRequest): Promise<MerchantAccessGrant> {
		if (actor.tenantId !== request.tenantId) {
			throw new ForbiddenException({ message: "API key cannot access another tenant", error: "TENANT_FORBIDDEN" });
		}
		const capabilities = await this.apiKeys.capabilitiesOf(actor);
		if (capabilities === null) {
			throw merchantAuthRequired();
		}
		if (!capabilities.includes(request.capability)) {
			throw new ForbiddenException({
				message: "Insufficient tenant API key permissions",
				error: "TENANT_API_KEY_CAPABILITY_REQUIRED",
				capability: request.capability,
			});
		}
		const locationId = request.locationId ?? null;
		if (actor.locationId !== null) {
			if (locationId !== null && locationId !== actor.locationId) {
				throw new ForbiddenException({ message: "This API key is limited to a different store", error: "API_KEY_LOCATION_FORBIDDEN" });
			}
			return { tenantId: request.tenantId, locationScope: "SELECTED", locationIds: [actor.locationId] };
		}
		return locationId === null
			? { tenantId: request.tenantId, locationScope: "ALL_LOCATIONS", locationIds: [] }
			: { tenantId: request.tenantId, locationScope: "SELECTED", locationIds: [locationId] };
	}
}
