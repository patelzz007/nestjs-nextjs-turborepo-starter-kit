import { ForbiddenException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import {
	epochMs,
	MERCHANT_CAPABILITY,
	ownMembershipListQuery,
	type CapabilitySlug,
	type EmailSendResult,
	type FileUploadRequest,
	type MembershipRole,
	type PermissionPair,
} from "@workspace/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { storedFile } from "../../../../../../e2e/support/file-lifecycle-fakes";
import { createTestPublicUrls } from "../../../../../../e2e/support/public-urls";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import type { ActorContext } from "../../../../../platform/application/actor-context";
import type { MerchantAccessTarget } from "../../../../../platform/application/ports/authorization.port";
import { RequestContextService } from "../../../../../platform/infrastructure/context/request-context";
import { LogService } from "@kit/logging";
import { requestLogFieldsSource } from "../../../../../platform/infrastructure/logging/logs.module";
import type { AccessControlPort, AccessDecision, AccessRequest } from "../../../../authorization/public-api";
import type { EmailRequestTransactionalPort } from "../../../../notifications/public-api";
import type { KybUploadRequest } from "../../../application/ports/kyb-files.port";
import { KYB_EVIDENCE_CAPABILITIES } from "../../../application/services/tenant-file-capabilities";
import { TenantAuditService, TransactionTenantAuditWriter } from "../../audit/tenant-audit.adapter";
import { PrismaOwnMembershipsReadRepository } from "../../persistence/prisma-own-memberships.read-repository";
import { tenancyEraser, tenantOwnershipBlocker } from "../../personal-data/tenancy-erasure";
import { RandomInviteTokens } from "../invite-tokens.adapter";
import { KybFilesAdapter, TransactionKybFiles } from "../kyb-files.adapter";
import { MerchantAccessAdapter } from "../merchant-access.adapter";
import { MerchantPortalAccessAdapter } from "../merchant-portal-access.adapter";
import { tenancyFlagFacts } from "../tenancy-flag-facts";
import { TenantContextService } from "../tenant-context.service";
import { TenantDirectoryAdapter } from "../tenant-directory.adapter";
import { MerchantInviteEmailPreviewAdapter, TransactionTenantEmails } from "../tenant-emails.adapter";
import { TenantFileAccessAdapter } from "../tenant-file-access.adapter";
import { TenantRewardAuthService } from "../tenant-reward-auth.service";

const NOW = epochMs(1_800_000_000_000);
const TENANT = "33333333-3333-4333-8333-333333333333";
const USER = "11111111-1111-4111-8111-111111111111";
const STORE = "44444444-4444-4444-8444-444444444444";
const OTHER_STORE = "55555555-5555-4555-8555-555555555555";
const REQUEST = { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null };
const USER_ACTOR: ActorContext = {
	kind: "user",
	userId: USER,
	sessionId: "s-1",
	tenantId: TENANT,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: REQUEST,
};
const MANAGE_REWARDS: CapabilitySlug = MERCHANT_CAPABILITY.manageRewards;
const KYB_UPLOAD: KybUploadRequest = { fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 1, checksumSha256: "a".repeat(64) };

/** A live membership row with its store scopes, as `resolveBySlug` reads it. */
function membershipRow(scopes: readonly { readonly scopeType: string; readonly locationId: string | null }[]): Record<string, string | bigint | null | readonly object[]> {
	return {
		id: "m-1",
		tenantId: TENANT,
		userId: USER,
		role: "MANAGER",
		status: "ACTIVE",
		displayName: null,
		createdAt: BigInt(NOW),
		updatedAt: BigInt(NOW),
		locationScopes: scopes,
	};
}

function tenantRow(scopes: readonly { readonly scopeType: string; readonly locationId: string | null }[]): Record<string, string | readonly object[]> {
	return { id: TENANT, slug: "brew", displayName: "Brew", memberships: [membershipRow(scopes)] };
}

const ALL_STORES = [{ scopeType: "ALL_LOCATIONS", locationId: null }];
const ONE_STORE = [{ scopeType: "SELECTED", locationId: STORE }];

function apiKeyActor(locationId: string | null, tenantId: string = TENANT): ActorContext {
	return { kind: "api_key", apiKeyId: "key-1", tenantId, locationId, terminalId: null, request: REQUEST };
}

describe("TenantContextService", () => {
	const prisma = new RecordingPrisma();
	const service = new TenantContextService(prisma.transactions(), createTestPublicUrls());
	const location = {
		id: STORE,
		tenantId: TENANT,
		name: "Main",
		code: "MAIN",
		addressText: null,
		city: "KUALA_LUMPUR",
		contactPhone: null,
		status: "ACTIVE",
		rejectionReason: null,
		createdAt: BigInt(NOW),
		updatedAt: BigInt(NOW),
	};
	const org = {
		id: TENANT,
		slug: "brew",
		displayName: "Brew",
		lifecycleState: "ACTIVE",
		createdAt: BigInt(NOW),
		updatedAt: BigInt(NOW),
		timeZone: "UTC",
		assets: [],
		merchantProfile: null,
	};

	beforeEach(() => {
		prisma.reset();
	});

	it("resolves a route key to a live tenant id, by slug or by id, or 404", async () => {
		prisma.answer("tenant.findFirst", { id: TENANT }, null);

		await expect(service.resolveTenantIdBySlug(TENANT)).resolves.toBe(TENANT);
		await expect(service.resolveTenantIdBySlug("brew")).rejects.toBeInstanceOf(NotFoundException);
		expect(prisma.argsOf("tenant.findFirst")).toMatchObject([{ where: { OR: [{ id: TENANT }, {}, {}] } }, { where: { OR: [{ slug: "brew" }, {}] } }]);
	});

	it("reads the member's tenant context with its primary store and merchant profile", async () => {
		const profile = {
			tenantId: TENANT,
			legalName: "Brew Sdn Bhd",
			category: "CAFE",
			city: "KUALA_LUMPUR",
			kybStatus: "APPROVED",
			contactEmail: "a@brew.test",
			contactPhone: null,
		};
		prisma.answer("tenant.findFirst", tenantRow(ALL_STORES)).answer(
			"tenant.findUnique",
			{
				...org,
				locations: [
					{ ...location, isPrimary: false },
					{ ...location, id: OTHER_STORE, isPrimary: true },
				],
				merchantProfile: profile,
			},
			{ ...org, locations: [{ ...location, isPrimary: false }] },
			{ ...org, locations: [] },
			null,
		);

		const context = await service.getContext(USER, "brew");
		const firstStore = await service.getContext(USER, "brew");
		const noStore = await service.getContext(USER, "brew");

		expect(context).toMatchObject({
			tenant: { id: TENANT, primaryLocationId: OTHER_STORE, logo: null },
			membership: { locationScopeType: "ALL_LOCATIONS" },
			merchantProfile: profile,
		});
		expect(firstStore).toMatchObject({ tenant: { primaryLocationId: STORE }, merchantProfile: null });
		expect(noStore.tenant.primaryLocationId).toBeNull();
		await expect(service.getContext(USER, "brew")).rejects.toBeInstanceOf(NotFoundException);
	});

	it("checks a store belongs to the tenant and to the member's scope", async () => {
		prisma.answer("tenant.findFirst", tenantRow(ONE_STORE)).answer("location.findFirst", { id: STORE }, { id: OTHER_STORE }, null);

		await expect(service.assertAccessibleLocation(USER, "brew", STORE)).resolves.toBeUndefined();
		await expect(service.assertAccessibleLocation(USER, "brew", OTHER_STORE)).rejects.toBeInstanceOf(ForbiddenException);
		await expect(service.assertAccessibleLocation(USER, "brew", OTHER_STORE)).rejects.toBeInstanceOf(NotFoundException);
	});
});

/** The access decision, faked: allowed for the listed permissions, by role. */
class AllowedPermissions implements AccessControlPort {
	public readonly requests: AccessRequest[] = [];

	public constructor(private readonly allowed: readonly PermissionPair[]) {}

	public decide(request: AccessRequest): Promise<AccessDecision> {
		this.requests.push(request);
		const allowed = this.allowed.some((permission) => permission.action === request.permission.action && permission.resource === request.permission.resource);
		return Promise.resolve(allowed ? { allowed: true, path: "role" } : { allowed: false, path: null });
	}

	public effectivePermissions(): Promise<readonly PermissionPair[]> {
		return Promise.resolve(this.allowed);
	}
}

describe("TenantRewardAuthService", () => {
	const prisma = new RecordingPrisma();
	const transactions = prisma.transactions();
	const context = new TenantContextService(transactions, createTestPublicUrls());

	beforeEach(() => {
		prisma.reset();
	});

	it("resolves the member's reward context, a tenant without a merchant profile reading PENDING, or 404", async () => {
		const auth = new TenantRewardAuthService(transactions, context, new AllowedPermissions([]), new TenantAuditService());
		prisma.answer("tenant.findFirst", tenantRow(ALL_STORES)).answer("tenant.findUnique", { displayName: "Brew", lifecycleState: "ACTIVE", merchantProfile: null }, null);

		await expect(auth.resolveTenantFromSlug(USER, "brew")).resolves.toMatchObject({ tenantId: TENANT, membership: { kybStatus: "PENDING", capabilities: [] } });
		await expect(auth.resolveTenantFromSlug(USER, "brew")).rejects.toBeInstanceOf(NotFoundException);
	});

	it("answers the tenant id a member's slug names, for the merchant-actor lookup", async () => {
		const auth = new TenantRewardAuthService(transactions, context, new AllowedPermissions([]), new TenantAuditService());
		prisma.answer("tenant.findFirst", tenantRow(ALL_STORES)).answer("tenant.findUnique", { displayName: "Brew", lifecycleState: "ACTIVE", merchantProfile: null });

		await expect(auth.tenantIdForMember(USER, "brew")).resolves.toBe(TENANT);
	});

	it("decides a capability about one record, audits it with the path, and answers a yes/no without auditing", async () => {
		const access = new AllowedPermissions([{ action: "UPDATE", resource: "REWARD" }]);
		const auth = new TenantRewardAuthService(transactions, context, access, new TenantAuditService());
		const target: MerchantAccessTarget = { resource: "REWARD", resourceId: "reward-1" };
		const role: MembershipRole = "MANAGER";
		const subject = { userId: USER, tenantId: TENANT, role };

		await auth.requireMembershipCapability(subject, MANAGE_REWARDS, target);
		await expect(auth.requireMembershipCapability(subject, MERCHANT_CAPABILITY.manageTeam)).rejects.toBeInstanceOf(ForbiddenException);
		await expect(auth.holdsMembershipCapability(subject, MANAGE_REWARDS, target)).resolves.toBe(true);

		expect(prisma.argsOf("tenantAuditLog.create")).toMatchObject([
			{ data: { resourceType: "REWARD", resourceId: "reward-1", decision: "Allow", metadata: { allowedBy: "role" } } },
			{ data: { resourceType: "Tenant", resourceId: TENANT, decision: "Deny" } },
		]);
		expect(access.requests).toMatchObject([{ target: { resource: "REWARD", resourceId: "reward-1" } }, {}, { target: {} }]);
	});
});

describe("MerchantAccessAdapter", () => {
	const prisma = new RecordingPrisma();
	const transactions = prisma.transactions();
	const context = new TenantContextService(transactions, createTestPublicUrls());

	beforeEach(() => {
		prisma.reset();
	});

	function adapter(keyCapabilities: readonly CapabilitySlug[] | null): MerchantAccessAdapter {
		const auth = new TenantRewardAuthService(transactions, context, new AllowedPermissions([{ action: "UPDATE", resource: "REWARD" }]), new TenantAuditService());
		return new MerchantAccessAdapter(auth, context, { capabilitiesOf: (): Promise<readonly CapabilitySlug[] | null> => Promise.resolve(keyCapabilities) });
	}

	it("grants a member their store scope, or the one store they named when it is theirs", async () => {
		prisma
			.answer("tenant.findFirst", tenantRow(ONE_STORE))
			.answer("location.findFirst", { id: STORE })
			.answer("tenant.findUnique", { displayName: "Brew", lifecycleState: "ACTIVE", merchantProfile: { kybStatus: "APPROVED" } });

		await expect(adapter(null).assertCapability(USER_ACTOR, { tenantId: "brew", capability: MANAGE_REWARDS })).resolves.toEqual({
			tenantId: "brew",
			locationScope: "SELECTED",
			locationIds: [STORE],
		});
		await expect(adapter(null).assertCapability(USER_ACTOR, { tenantId: "brew", capability: MANAGE_REWARDS, locationId: STORE })).resolves.toEqual({
			tenantId: "brew",
			locationScope: "SELECTED",
			locationIds: [STORE],
		});
		await expect(adapter(null).assertCapability(USER_ACTOR, { tenantId: "brew", capability: MANAGE_REWARDS, locationId: null })).resolves.toMatchObject({
			locationScope: "SELECTED",
		});
	});

	it("grants an API key its scope: its store, the named store, or every store", async () => {
		const access = adapter([MANAGE_REWARDS]);

		await expect(access.assertCapability(apiKeyActor(STORE), { tenantId: TENANT, capability: MANAGE_REWARDS })).resolves.toEqual({
			tenantId: TENANT,
			locationScope: "SELECTED",
			locationIds: [STORE],
		});
		await expect(access.assertCapability(apiKeyActor(STORE), { tenantId: TENANT, capability: MANAGE_REWARDS, locationId: STORE })).resolves.toMatchObject({
			locationIds: [STORE],
		});
		await expect(access.assertCapability(apiKeyActor(null), { tenantId: TENANT, capability: MANAGE_REWARDS })).resolves.toEqual({
			tenantId: TENANT,
			locationScope: "ALL_LOCATIONS",
			locationIds: [],
		});
		await expect(access.assertCapability(apiKeyActor(null), { tenantId: TENANT, capability: MANAGE_REWARDS, locationId: STORE })).resolves.toEqual({
			tenantId: TENANT,
			locationScope: "SELECTED",
			locationIds: [STORE],
		});
	});

	it("refuses an API key of another tenant, a dead key, a missing capability, another store, and an anonymous caller", async () => {
		const request = { tenantId: TENANT, capability: MANAGE_REWARDS };

		await expect(adapter([MANAGE_REWARDS]).assertCapability(apiKeyActor(null, "other"), request)).rejects.toMatchObject({ response: { error: "TENANT_FORBIDDEN" } });
		await expect(adapter(null).assertCapability(apiKeyActor(null), request)).rejects.toBeInstanceOf(UnauthorizedException);
		await expect(adapter([]).assertCapability(apiKeyActor(null), request)).rejects.toMatchObject({ response: { error: "TENANT_API_KEY_CAPABILITY_REQUIRED" } });
		await expect(adapter([MANAGE_REWARDS]).assertCapability(apiKeyActor(STORE), { ...request, locationId: OTHER_STORE })).rejects.toMatchObject({
			response: { error: "API_KEY_LOCATION_FORBIDDEN" },
		});
		await expect(adapter([]).assertCapability({ kind: "anonymous", tenantId: null, request: REQUEST }, request)).rejects.toBeInstanceOf(UnauthorizedException);
	});

	it("answers whether a member or a key holds a capability, never an anonymous caller", async () => {
		prisma.answer("tenant.findFirst", tenantRow(ALL_STORES)).answer("tenant.findUnique", { displayName: "Brew", lifecycleState: "ACTIVE", merchantProfile: null });

		await expect(adapter(null).holds(USER_ACTOR, { tenantId: "brew", capability: MANAGE_REWARDS })).resolves.toBe(true);
		await expect(adapter([MANAGE_REWARDS]).holds(apiKeyActor(null), { tenantId: TENANT, capability: MANAGE_REWARDS })).resolves.toBe(true);
		await expect(adapter(null).holds(apiKeyActor(null), { tenantId: TENANT, capability: MANAGE_REWARDS })).resolves.toBe(false);
		await expect(adapter([MANAGE_REWARDS]).holds(apiKeyActor(null, "other"), { tenantId: TENANT, capability: MANAGE_REWARDS })).resolves.toBe(false);
		await expect(adapter([]).holds({ kind: "anonymous", tenantId: null, request: REQUEST }, { tenantId: TENANT, capability: MANAGE_REWARDS })).resolves.toBe(false);
	});
});

describe("TenantDirectoryAdapter", () => {
	it("resolves and reads through the tenant context for the user actor", async () => {
		const prisma = new RecordingPrisma();
		const transactions = prisma.transactions();
		const directory = new TenantDirectoryAdapter(new TenantContextService(transactions, createTestPublicUrls()), new PrismaOwnMembershipsReadRepository(transactions));
		prisma
			.answer("tenant.findFirst", { id: TENANT }, tenantRow(ALL_STORES))
			.answer("location.findFirst", { id: STORE })
			.answer("tenant.findUnique", {
				id: TENANT,
				slug: "brew",
				displayName: "Brew",
				lifecycleState: "ACTIVE",
				createdAt: BigInt(NOW),
				updatedAt: BigInt(NOW),
				timeZone: "UTC",
				assets: [],
				merchantProfile: null,
				locations: [],
			});

		await expect(directory.resolveTenantId("brew")).resolves.toBe(TENANT);
		await expect(directory.resolveMember(USER_ACTOR, "brew")).resolves.toMatchObject({ tenantId: TENANT, slug: "brew", userId: USER, membership: { id: "m-1" } });
		await expect(directory.assertAccessibleLocation(USER_ACTOR, "brew", STORE)).resolves.toBeUndefined();
		await expect(directory.getContext(USER_ACTOR, "brew")).resolves.toMatchObject({ tenant: { id: TENANT } });
		await expect(directory.listMembershipsForUser(USER_ACTOR, ownMembershipListQuery.schema.parse({}))).resolves.toMatchObject({ items: [] });
	});
});

describe("TenantFileAccessAdapter", () => {
	it("decides a KYB file by the caller's live role and the capability gate", async () => {
		const prisma = new RecordingPrisma();
		const gate = { requireMembershipCapability: vi.fn<(subject: object, capability: string) => Promise<void>>().mockResolvedValue(undefined) };
		const rule = new TenantFileAccessAdapter(prisma.transactions(), gate).ruleFor(["MERCHANT_KYB"], KYB_EVIDENCE_CAPABILITIES);
		prisma.answer("membership.findFirst", { role: "OWNER" }, null);

		const upload = { category: "MERCHANT_KYB", tenantId: TENANT, ...KYB_UPLOAD } satisfies FileUploadRequest;

		await rule.assertCanUpload({ userId: USER, isSuperAdmin: false }, upload);
		await expect(rule.assertCanUpload({ userId: USER, isSuperAdmin: false }, upload)).rejects.toThrow(KYB_EVIDENCE_CAPABILITIES.deniedMessage);

		expect(rule.categories).toEqual(["MERCHANT_KYB"]);
		expect(gate.requireMembershipCapability).toHaveBeenCalledWith({ userId: USER, tenantId: TENANT, role: "OWNER" }, KYB_EVIDENCE_CAPABILITIES.manage);
	});
});

describe("KYB files", () => {
	const file = storedFile({ tenantId: TENANT });
	const files = {
		findLiveFiles: vi.fn<(ids: readonly string[]) => Promise<(typeof file)[]>>(),
		createDownloadUrl: vi.fn().mockResolvedValue({ downloadUrl: "https://files.test/a", expiresAt: NOW, fileId: file.id }),
		createUploadUrl: vi.fn().mockResolvedValue({ fileId: file.id }),
		completeUpload: vi.fn().mockResolvedValue({ fileId: file.id }),
	};

	beforeEach(() => {
		files.findLiveFiles.mockReset().mockResolvedValue([file]);
	});

	it("describes live files, and makes a download link only for one that is live", async () => {
		const adapter = new KybFilesAdapter(files);

		await expect(adapter.describe([file.id])).resolves.toMatchObject([{ id: file.id, tenantId: TENANT, createdAt: Number(file.createdAt) }]);
		await expect(adapter.createDownloadUrl(file.id, "attachment")).resolves.toEqual({ downloadUrl: "https://files.test/a", expiresAt: NOW });
		files.findLiveFiles.mockResolvedValue([]);
		await expect(adapter.createDownloadUrl(file.id, "inline")).resolves.toEqual({ downloadUrl: null, expiresAt: null });
	});

	it("uploads KYB evidence for the tenant, and describes files on the caller's transaction", async () => {
		const adapter = new KybFilesAdapter(files);
		const prisma = new RecordingPrisma();

		await adapter.createUploadUrl(USER, TENANT, KYB_UPLOAD);
		await adapter.completeUpload(USER, file.id, KYB_UPLOAD.checksumSha256);
		await expect(new TransactionKybFiles(prisma.client, files).describe([file.id])).resolves.toHaveLength(1);

		expect(files.createUploadUrl).toHaveBeenCalledWith(USER, { category: "MERCHANT_KYB", ...KYB_UPLOAD, tenantId: TENANT });
		expect(files.completeUpload).toHaveBeenCalledWith(USER, file.id, { checksumSha256: KYB_UPLOAD.checksumSha256 });
		expect(files.findLiveFiles).toHaveBeenLastCalledWith([file.id], prisma.client);
	});
});

describe("RandomInviteTokens", () => {
	it("issues a random token stored only as its hash", () => {
		const tokens = new RandomInviteTokens();
		const issued = tokens.issue();

		expect(issued.rawToken).toMatch(/^[0-9a-f]{64}$/);
		expect(tokens.hash(issued.rawToken)).toBe(issued.tokenHash);
		expect(tokens.issue().rawToken).not.toBe(issued.rawToken);
	});
});

describe("MerchantPortalAccessAdapter", () => {
	it("finds the merchant tenant a signing-in user belongs to, or whether a team invite waits", async () => {
		const prisma = new RecordingPrisma();
		const adapter = new MerchantPortalAccessAdapter(prisma.transactions());
		prisma.answer("membership.findFirst", { tenant: { slug: "brew" } }, null).answer("tenantInvitation.count", 1, 0);

		await expect(adapter.findAccess(USER, "a@acme.test", NOW)).resolves.toEqual({ tenantSlug: "brew", hasPendingTeamInvite: false });
		await expect(adapter.findAccess(USER, "a@acme.test", NOW)).resolves.toEqual({ tenantSlug: null, hasPendingTeamInvite: true });
		await expect(adapter.findAccess(USER, "a@acme.test", NOW)).resolves.toEqual({ tenantSlug: null, hasPendingTeamInvite: false });
	});
});

describe("tenancyFlagFacts", () => {
	it("knows whether a person works at a tenant, and at one of its stores", async () => {
		const prisma = new RecordingPrisma();
		const facts = tenancyFlagFacts(prisma.transactions());
		prisma.answer("membership.findFirst", null, { id: "m-1" }, { id: "m-1" }, { id: "m-1" }).answer("membershipLocationScope.count", 1, 0);

		await expect(facts.worksAt?.(USER, TENANT, null)).resolves.toBe(false);
		await expect(facts.worksAt?.(USER, TENANT, null)).resolves.toBe(true);
		await expect(facts.worksAt?.(USER, TENANT, STORE)).resolves.toBe(true);
		await expect(facts.worksAt?.(USER, TENANT, STORE)).resolves.toBe(false);
	});
});

describe("tenant emails", () => {
	const config = createTestTypedConfig();
	const refused: EmailSendResult = { ok: false, reason: "rate-limited" };

	function requests(...results: readonly EmailSendResult[]): EmailRequestTransactionalPort & { readonly sent: string[] } {
		const sent: string[] = [];
		const queue = [...results];
		return {
			sent,
			request: (template): Promise<EmailSendResult> => {
				sent.push(template.props.to);
				return Promise.resolve(queue.shift() ?? { ok: true, id: "log-1", mode: "queued" });
			},
		};
	}

	it("requests the team and merchant invites, warning without the token when one is refused", async () => {
		const logs = new LogService(requestLogFieldsSource(new RequestContextService()));
		const warn = vi.spyOn(logs, "warn").mockImplementation((): void => undefined);
		const port = requests(refused, { ok: false, reason: "invalid-props", detail: "bad to" });
		const emails = new TransactionTenantEmails(port, config, logs);

		await emails.sendTeamInvite({
			invitationId: "inv-1",
			to: "a@acme.test",
			tenantName: "Brew",
			role: "CASHIER",
			locationSummary: "All stores",
			rawToken: "secret",
			expiresInDays: 7,
		});
		await emails.sendMerchantInvite({ invitationId: "inv-2", to: "b@acme.test", businessName: "Bean", city: "MELAKA", rawToken: "secret", expiresInDays: 7 });
		await emails.sendMerchantInvite({ invitationId: "inv-3", to: "c@acme.test", businessName: "Bean", city: "MELAKA", rawToken: "secret", expiresInDays: 7 });

		expect(port.sent).toEqual(["a@acme.test", "b@acme.test", "c@acme.test"]);
		expect(warn.mock.calls).toEqual([
			["Team member invite email failed", { context: "TenantEmails", metadata: { inviteId: "inv-1", reason: "rate-limited" } }],
			["Merchant invite email failed", { context: "TenantEmails", metadata: { inviteId: "inv-2", reason: "invalid-props", detail: "bad to" } }],
		]);
		expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
	});

	it("previews the merchant invite with the sample business name when none is given", () => {
		const preview = new MerchantInviteEmailPreviewAdapter(config);

		expect(preview.previewMerchantInvite({ city: "KUALA_LUMPUR" }).html).toContain("preview-invite-token");
		expect(preview.previewMerchantInvite({ city: "MELAKA", businessName: "Bean Bar" }).html).toContain("Bean Bar");
	});
});

describe("tenancy erasure", () => {
	const actor: ActorContext = USER_ACTOR;

	it("ends the account's memberships and removes its invitations and requests", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("membership.updateMany", { count: 1 }).answer("tenantInvitation.deleteMany", { count: 2 }).answer("tenantAccessRequest.deleteMany", { count: 0 });

		await expect(tenancyEraser(prisma.transactions()).erase({ userId: USER, email: "a@acme.test", actor })).resolves.toBe(3);
	});

	it("blocks erasing a tenant owner", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("membership.count", 1, 0);
		const blocker = tenantOwnershipBlocker(prisma.transactions());

		const [reason] = await blocker.blockers(USER, "a@acme.test");

		expect(reason).toContain("You own a business");
		await expect(blocker.blockers(USER, "a@acme.test")).resolves.toEqual([]);
	});
});

describe("tenant audit", () => {
	it("records an entry on the unit-of-work transaction, without a decision or metadata when none is given", async () => {
		const prisma = new RecordingPrisma();

		await new TransactionTenantAuditWriter(prisma.client, new TenantAuditService()).record({
			tenantId: TENANT,
			actorUserId: USER,
			action: "store.create",
			resourceType: "Location",
			resourceId: STORE,
		});

		expect(prisma.argsOf("tenantAuditLog.create")).toEqual([
			{ data: { tenantId: TENANT, actorUserId: USER, action: "store.create", resourceType: "Location", resourceId: STORE, decision: null, correlationId: null } },
		]);
	});
});
