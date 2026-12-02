import { describe, expect, it } from "vitest";

import { DomainErrorCodeSchema } from "../../../../platform/domain/errors/error-codes";
import {
	AccessRequestAlreadyReviewedError,
	AccessRequestPendingError,
	InviteAccountExistsError,
	LocationRequestQuotaExceededError,
	LocationStatusConflictError,
	MembershipUpdateDuringImpersonationError,
	OnboardingAccountRaceError,
	OnboardingDocumentsClosedError,
	PrimaryLocationCloseRefusedError,
	TenantAppealPendingError,
	TenantNotProvisioningError,
	TenantProvisioningDisabledError,
	TenantRouteNotActiveError,
	TenantSlugTakenError,
} from "../errors/tenants.errors";

describe("tenancy domain errors", () => {
	it("each names itself, carries its catalogued code, and says what was refused", () => {
		const cases = [
			{ error: new AccessRequestAlreadyReviewedError(), code: "TENANT_ACCESS_REQUEST_ALREADY_REVIEWED", message: "This access request has already been reviewed" },
			{ error: new AccessRequestPendingError(), code: "TENANT_ACCESS_REQUEST_PENDING", message: "Access request already pending" },
			{
				error: new MembershipUpdateDuringImpersonationError(),
				code: "TENANT_MEMBERSHIP_UPDATE_DURING_IMPERSONATION",
				message: "A membership's display name cannot be changed during impersonation.",
			},
			{ error: new InviteAccountExistsError(), code: "TENANT_INVITE_ACCOUNT_EXISTS", message: "An account already exists for this email. Sign in to accept the invitation." },
			{ error: new OnboardingAccountRaceError(), code: "CONFLICT", message: "This email address was registered while onboarding ran. Try again." },
			{
				error: new OnboardingDocumentsClosedError(),
				code: "MERCHANT_ONBOARDING_DOCUMENTS_CLOSED",
				message: "This onboarding link can no longer be used for documents — sign in and submit verification documents from the merchant dashboard",
			},
			{ error: new TenantNotProvisioningError(), code: "TENANT_NOT_PROVISIONING", message: "Only a tenant in provisioning can be activated" },
			{ error: new TenantSlugTakenError(), code: "TENANT_SLUG_TAKEN", message: "A tenant with this slug already exists" },
			{
				error: new TenantProvisioningDisabledError(),
				code: "TENANT_PROVISIONING_DISABLED",
				message: "This deployment serves a single tenant: new merchants cannot be invited",
			},
			{ error: new LocationStatusConflictError("The store changed meanwhile"), code: "TENANT_LOCATION_STATUS_CONFLICT", message: "The store changed meanwhile" },
			{ error: new PrimaryLocationCloseRefusedError(), code: "TENANT_LOCATION_PRIMARY_CANNOT_CLOSE", message: "The primary store cannot be closed" },
			{ error: new LocationRequestQuotaExceededError(), code: "BAD_REQUEST", message: "Too many store requests are already pending review" },
			{ error: new TenantRouteNotActiveError(), code: "TENANT_NOT_ACTIVE", message: "This tenant is not active" },
			{ error: new TenantAppealPendingError(), code: "TENANT_APPEAL_PENDING", message: "An appeal is already waiting for review" },
		];

		for (const { error, code, message } of cases) {
			expect(error.name).toBe(error.constructor.name);
			expect(DomainErrorCodeSchema.parse(error.code)).toBe(code);
			expect(error.message).toEqual(message);
			expect(error.details).toStrictEqual({});
		}
	});
});
