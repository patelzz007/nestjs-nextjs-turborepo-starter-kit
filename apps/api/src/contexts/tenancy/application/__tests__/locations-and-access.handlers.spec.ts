import { describe, expect, it } from "vitest";

import { NotFoundError } from "../../../../platform/application/errors/app-error";
import { FakeMerchantAccessPort } from "../../../../platform/application/__tests__/fakes/fake-merchant-access.port";
import {
	AccessRequestPendingError,
	AlreadyMemberError,
	InvalidLocationsError,
	LocationRequestQuotaExceededError,
	MemberLastStoreError,
	MembershipUpdateDuringImpersonationError,
	ScopeEscalationError,
} from "../../domain/errors/tenants.errors";
import { MAX_PENDING_LOCATION_REQUESTS_PER_TENANT } from "../../domain/policies/location-request-quota.policy";
import { CloseLocationCommand } from "../commands/close-location/close-location.command";
import { CloseLocationHandler } from "../commands/close-location/close-location.handler";
import { CreateLocationAsAdminCommand } from "../commands/create-location-as-admin/create-location-as-admin.command";
import { CreateLocationAsAdminHandler } from "../commands/create-location-as-admin/create-location-as-admin.handler";
import { ProposeLocationCommand } from "../commands/propose-location/propose-location.command";
import { ProposeLocationHandler } from "../commands/propose-location/propose-location.handler";
import { RemoveMemberFromLocationCommand } from "../commands/remove-member-from-location/remove-member-from-location.command";
import { RemoveMemberFromLocationHandler } from "../commands/remove-member-from-location/remove-member-from-location.handler";
import { RenameOwnMembershipCommand } from "../commands/rename-own-membership/rename-own-membership.command";
import { RenameOwnMembershipHandler } from "../commands/rename-own-membership/rename-own-membership.handler";
import { RequestTenantAccessCommand } from "../commands/request-tenant-access/request-tenant-access.command";
import { RequestTenantAccessHandler } from "../commands/request-tenant-access/request-tenant-access.handler";
import { ResubmitLocationCommand } from "../commands/resubmit-location/resubmit-location.command";
import { ResubmitLocationHandler } from "../commands/resubmit-location/resubmit-location.handler";
import { ReviewAccessRequestCommand, type ReviewAccessRequestInput } from "../commands/review-access-request/review-access-request.command";
import { ReviewAccessRequestHandler } from "../commands/review-access-request/review-access-request.handler";
import { ReviewLocationCommand } from "../commands/review-location/review-location.command";
import { ReviewLocationHandler } from "../commands/review-location/review-location.handler";
import { ADMIN_ID, CLOCK, FakeTenantDirectory, MEMBER_ID, NOW, OWNER_ID, TENANT_ID, TENANT_SLUG, TenancyStore, userActor } from "./fakes/tenancy-store.fakes";

const STORE_A = "0199a1b2-0000-7000-8000-00000000a001";
const STORE_B = "0199a1b2-0000-7000-8000-00000000a002";
const DRAFT = { name: "Kopi Bangsar", addressText: "Bangsar" };

describe("ProposeLocationHandler", () => {
	function propose(store: TenancyStore): ReturnType<ProposeLocationHandler["execute"]> {
		return new ProposeLocationHandler(store.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), CLOCK).execute(
			new ProposeLocationCommand(userActor(OWNER_ID), { tenantSlug: TENANT_SLUG, ...DRAFT, contactPhone: "+60123456789" }),
		);
	}

	it("requests a store in the merchant's city under the tenant's lock, audited", async () => {
		const store = new TenancyStore();
		store.seedTenant({}, "MELAKA");

		const response = await propose(store);

		expect(response).toMatchObject({ name: "Kopi Bangsar", status: "PENDING_APPROVAL", city: "MELAKA", contactPhone: "+60123456789", isPrimary: false });
		expect(store.lockedTenants).toStrictEqual([TENANT_ID]);
		expect(store.auditActions()).toStrictEqual(["tenant.location.requested"]);
	});

	it("refuses a tenant with no merchant profile, and one already at its pending quota", async () => {
		const noProfile = new TenancyStore();
		noProfile.seedTenant({}, null);
		await expect(propose(noProfile)).rejects.toBeInstanceOf(NotFoundError);

		const full = new TenancyStore();
		full.seedTenant();
		for (let index = 0; index < MAX_PENDING_LOCATION_REQUESTS_PER_TENANT; index += 1) {
			full.seedLocation({ status: "PENDING_APPROVAL" });
		}
		await expect(propose(full)).rejects.toBeInstanceOf(LocationRequestQuotaExceededError);
	});
});

describe("ResubmitLocationHandler", () => {
	it("sends a rejected store back for review with corrected details, and answers not found for a missing one", async () => {
		const store = new TenancyStore();
		const rejected = store.seedLocation({ status: "REJECTED", rejectionReason: "Blurry" });
		const handler = new ResubmitLocationHandler(store.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), CLOCK);

		const response = await handler.execute(new ResubmitLocationCommand(userActor(OWNER_ID), { tenantSlug: TENANT_SLUG, locationId: rejected.id, ...DRAFT }));

		expect(response).toMatchObject({ name: "Kopi Bangsar", status: "PENDING_APPROVAL", rejectionReason: null, contactPhone: null });
		expect(store.auditActions()).toStrictEqual(["tenant.location.resubmitted"]);
		await expect(handler.execute(new ResubmitLocationCommand(userActor(OWNER_ID), { tenantSlug: TENANT_SLUG, locationId: "missing", ...DRAFT }))).rejects.toBeInstanceOf(
			NotFoundError,
		);
	});
});

describe("ReviewLocationHandler", () => {
	it("approves, and rejects with the trimmed reason, audited per decision", async () => {
		const store = new TenancyStore();
		const first = store.seedLocation({ status: "PENDING_APPROVAL" });
		const second = store.seedLocation({ status: "PENDING_APPROVAL" });
		const handler = new ReviewLocationHandler(store.uow, CLOCK);

		await handler.execute(new ReviewLocationCommand(userActor(ADMIN_ID), { tenantId: TENANT_ID, locationId: first.id, approve: true }));
		const rejected = await handler.execute(
			new ReviewLocationCommand(userActor(ADMIN_ID), { tenantId: TENANT_ID, locationId: second.id, approve: false, rejectionReason: "  Address not found  " }),
		);

		expect(store.locations.get(first.id)?.status).toBe("ACTIVE");
		expect(rejected).toMatchObject({ status: "REJECTED", rejectionReason: "Address not found" });
		expect(store.auditActions()).toStrictEqual(["tenant.location.approved", "tenant.location.rejected"]);
	});

	it("records a rejection with no reason as none, and answers not found for a missing store", async () => {
		const store = new TenancyStore();
		const pending = store.seedLocation({ status: "PENDING_APPROVAL" });
		const handler = new ReviewLocationHandler(store.uow, CLOCK);

		expect(await handler.execute(new ReviewLocationCommand(userActor(ADMIN_ID), { tenantId: TENANT_ID, locationId: pending.id, approve: false }))).toMatchObject({
			rejectionReason: null,
		});
		await expect(handler.execute(new ReviewLocationCommand(userActor(ADMIN_ID), { tenantId: TENANT_ID, locationId: "missing", approve: true }))).rejects.toBeInstanceOf(
			NotFoundError,
		);
	});
});

describe("CreateLocationAsAdminHandler", () => {
	it("adds a store in the city asked for or the merchant's own, approved at once or left for review", async () => {
		const store = new TenancyStore();
		store.seedTenant({}, "KUALA_LUMPUR");
		const handler = new CreateLocationAsAdminHandler(store.uow, CLOCK);

		const approved = await handler.execute(new CreateLocationAsAdminCommand(userActor(ADMIN_ID), { tenantId: TENANT_ID, ...DRAFT, city: "MELAKA", approveImmediately: true }));
		const waiting = await handler.execute(new CreateLocationAsAdminCommand(userActor(ADMIN_ID), { tenantId: TENANT_ID, ...DRAFT, approveImmediately: false }));

		expect([approved.status, approved.city, waiting.status, waiting.city]).toStrictEqual(["ACTIVE", "MELAKA", "PENDING_APPROVAL", "KUALA_LUMPUR"]);
		expect(store.audit.map((entry) => entry.metadata)).toStrictEqual([{ status: "ACTIVE" }, { status: "PENDING_APPROVAL" }]);
	});

	it("refuses a tenant with no merchant profile", async () => {
		const store = new TenancyStore();
		store.seedTenant({}, null);

		await expect(
			new CreateLocationAsAdminHandler(store.uow, CLOCK).execute(
				new CreateLocationAsAdminCommand(userActor(ADMIN_ID), { tenantId: TENANT_ID, ...DRAFT, approveImmediately: true }),
			),
		).rejects.toBeInstanceOf(NotFoundError);
	});
});

describe("CloseLocationHandler", () => {
	it("closes the store with its member scopes, tills and keys, audited with what it took", async () => {
		const store = new TenancyStore();
		const closing = store.seedLocation({ id: STORE_A });
		store.seedMembership({ scopeRows: [{ scopeType: "SELECTED", locationId: STORE_A }] });
		const handler = new CloseLocationHandler(store.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), CLOCK);

		const response = await handler.execute(new CloseLocationCommand(userActor(OWNER_ID), { tenantSlug: TENANT_SLUG, locationId: closing.id, reason: "Lease ended" }));

		expect(response).toStrictEqual({ locationId: STORE_A, closedAt: NOW, reason: "Lease ended", memberScopesRemoved: 1, terminalsRemoved: 1, apiKeysRevoked: 2 });
		expect(store.closedLocationIds.has(STORE_A)).toBe(true);
		expect(store.closures).toStrictEqual([{ tenantId: TENANT_ID, locationId: STORE_A, closedByUserId: OWNER_ID, closedAt: NOW }]);
		expect(store.audit).toMatchObject([{ action: "tenant.location.closed", metadata: { memberScopesRemoved: 1, terminalsRemoved: 1, apiKeysRevoked: 2 } }]);
		await expect(handler.execute(new CloseLocationCommand(userActor(OWNER_ID), { tenantSlug: TENANT_SLUG, locationId: STORE_A, reason: "Again" }))).rejects.toBeInstanceOf(
			NotFoundError,
		);
	});
});

describe("RemoveMemberFromLocationHandler", () => {
	function remove(store: TenancyStore, membershipId: string, allowNoLocations: boolean, locationId = STORE_A): ReturnType<RemoveMemberFromLocationHandler["execute"]> {
		return new RemoveMemberFromLocationHandler(store.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), CLOCK).execute(
			new RemoveMemberFromLocationCommand(userActor(OWNER_ID), { tenantSlug: TENANT_SLUG, membershipId, locationId, allowNoLocations }),
		);
	}

	it("takes one store out of a member's scope, audited with what remains", async () => {
		const store = new TenancyStore();
		const member = store.seedMembership({
			scopeRows: [
				{ scopeType: "SELECTED", locationId: STORE_A },
				{ scopeType: "SELECTED", locationId: STORE_B },
			],
		});

		expect(await remove(store, member.id, false)).toStrictEqual({ membershipId: member.id, locationId: STORE_A, removedAt: NOW, remainingLocationIds: [STORE_B] });
		expect(store.audit).toMatchObject([{ action: "membership.removed_from_location", metadata: { memberUserId: MEMBER_ID, remainingStores: 1 } }]);
	});

	it("answers not found for a missing member and a store outside their scope, and keeps a last store unless told otherwise", async () => {
		const store = new TenancyStore();
		const member = store.seedMembership({ scopeRows: [{ scopeType: "SELECTED", locationId: STORE_A }] });

		await expect(remove(store, "missing", false)).rejects.toBeInstanceOf(NotFoundError);
		await expect(remove(store, member.id, false, STORE_B)).rejects.toBeInstanceOf(NotFoundError);
		await expect(remove(store, member.id, false)).rejects.toBeInstanceOf(MemberLastStoreError);
		expect((await remove(store, member.id, true)).remainingLocationIds).toStrictEqual([]);
	});
});

describe("RenameOwnMembershipHandler", () => {
	it("changes the caller's own display name, audited with the one it replaced", async () => {
		const store = new TenancyStore();
		store.seedMembership({ userId: MEMBER_ID, displayName: "Old" });

		const response = await new RenameOwnMembershipHandler(store.uow, new FakeTenantDirectory(), CLOCK).execute(
			new RenameOwnMembershipCommand(userActor(MEMBER_ID), { tenantSlug: TENANT_SLUG, displayName: "New" }),
		);

		expect(response).toMatchObject({ userId: MEMBER_ID, displayName: "New" });
		expect(store.audit).toMatchObject([{ action: "membership.display_name_updated", metadata: { previousDisplayName: "Old", displayName: "New" } }]);
	});

	it("refuses during impersonation, and answers not found without an active membership", async () => {
		const store = new TenancyStore();
		store.seedMembership({ userId: MEMBER_ID, status: "SUSPENDED" });
		const handler = new RenameOwnMembershipHandler(store.uow, new FakeTenantDirectory(), CLOCK);

		await expect(
			handler.execute(new RenameOwnMembershipCommand(userActor(MEMBER_ID, TENANT_ID, ADMIN_ID), { tenantSlug: TENANT_SLUG, displayName: "x" })),
		).rejects.toBeInstanceOf(MembershipUpdateDuringImpersonationError);
		await expect(handler.execute(new RenameOwnMembershipCommand(userActor(MEMBER_ID), { tenantSlug: TENANT_SLUG, displayName: "x" }))).rejects.toBeInstanceOf(NotFoundError);
	});
});

describe("RequestTenantAccessHandler", () => {
	it("opens a pending request, audited, and refuses a second one", async () => {
		const store = new TenancyStore();
		const handler = new RequestTenantAccessHandler(store.uow, new FakeTenantDirectory(), CLOCK);

		const response = await handler.execute(new RequestTenantAccessCommand(userActor(MEMBER_ID), { tenantSlug: TENANT_SLUG, message: "I work the morning shift" }));

		expect(response).toMatchObject({ tenantId: TENANT_ID, userId: MEMBER_ID, status: "PENDING", message: "I work the morning shift" });
		expect(store.auditActions()).toStrictEqual(["membership.access_request_created"]);
		await expect(handler.execute(new RequestTenantAccessCommand(userActor(MEMBER_ID), { tenantSlug: TENANT_SLUG }))).rejects.toBeInstanceOf(AccessRequestPendingError);
	});
});

describe("ReviewAccessRequestHandler", () => {
	function review(store: TenancyStore, input: ReviewAccessRequestInput, access = new FakeMerchantAccessPort()): Promise<void> {
		return new ReviewAccessRequestHandler(store.uow, new FakeTenantDirectory(), access, CLOCK).execute(new ReviewAccessRequestCommand(userActor(OWNER_ID), input));
	}

	it("approves into a membership with the granted role and stores, audited", async () => {
		const store = new TenancyStore();
		store.seedLocation({ id: STORE_A });
		const request = store.seedAccessRequest(MEMBER_ID);

		await review(store, { tenantSlug: TENANT_SLUG, requestId: request.id, approve: true, role: "MANAGER", locationScopeType: "SELECTED", locationIds: [STORE_A] });

		expect(store.accessRequests.get(request.id)?.currentStatus).toBe("APPROVED");
		expect([...store.memberships.values()].map((membership) => [membership.userId, membership.role, membership.scope.locationIds])).toStrictEqual([
			[MEMBER_ID, "MANAGER", [STORE_A]],
		]);
		expect(store.audit).toMatchObject([{ action: "membership.access_request_approved", metadata: { locationIds: STORE_A, role: "MANAGER" } }]);
	});

	it("rejects without a membership, audited", async () => {
		const store = new TenancyStore();
		const request = store.seedAccessRequest(MEMBER_ID);

		await review(store, { tenantSlug: TENANT_SLUG, requestId: request.id, approve: false });

		expect(store.accessRequests.get(request.id)?.currentStatus).toBe("REJECTED");
		expect(store.memberships.size).toBe(0);
		expect(store.auditActions()).toStrictEqual(["membership.access_request_rejected"]);
	});

	it("refuses a missing request, stores the reviewer cannot grant, closed stores, and a requester who already joined", async () => {
		const store = new TenancyStore();
		const request = store.seedAccessRequest(MEMBER_ID);
		const approve = {
			tenantSlug: TENANT_SLUG,
			requestId: request.id,
			approve: true,
			role: "CASHIER",
			locationScopeType: "SELECTED",
			locationIds: [STORE_A],
		} satisfies ReviewAccessRequestInput;

		await expect(review(store, { ...approve, requestId: "missing" })).rejects.toBeInstanceOf(NotFoundError);
		await expect(review(store, approve, new FakeMerchantAccessPort().grantLocations([STORE_B]))).rejects.toBeInstanceOf(ScopeEscalationError);
		await expect(review(store, approve)).rejects.toBeInstanceOf(InvalidLocationsError);

		const joined = new TenancyStore();
		const pending = joined.seedAccessRequest(MEMBER_ID);
		joined.seedMembership({ userId: MEMBER_ID });
		await expect(review(joined, { ...approve, requestId: pending.id, locationScopeType: "ALL_LOCATIONS", locationIds: [] })).rejects.toThrow(
			new AlreadyMemberError("The requester is already a member of this tenant"),
		);
	});
});
