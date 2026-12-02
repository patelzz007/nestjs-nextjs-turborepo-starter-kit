import { epochMs, type EpochMs, type PilotCity } from "@workspace/shared";

import { actingUserId, type ActorContext } from "../../../../../platform/application/actor-context";
import { NotFoundError } from "../../../../../platform/application/errors/app-error";
import type { Clock } from "../../../../../platform/application/clock.port";
import { TransactionalEventCollector } from "../../../../../platform/application/events/transactional-event-collector";
import type { AccountProfile, CreatedAccount, NewAccount } from "../../../../../platform/application/ports/account-provisioning.port";
import type { MerchantAccessGrant } from "../../../../../platform/application/ports/authorization.port";
import type { LocationClosureRequest, LocationClosureResult } from "../../../../../platform/application/ports/location-closure.port";
import type { RedemptionCustomer } from "../../../../../platform/application/ports/redemption-customer.port";
import { InMemoryUnitOfWork } from "../../../../../platform/application/__tests__/fakes/in-memory-unit-of-work";
import { AccessRequest, type AccessRequestState } from "../../../domain/aggregates/access-request.aggregate";
import type { CustomerBan } from "../../../domain/aggregates/customer-ban.aggregate";
import { Invitation, type InvitationState } from "../../../domain/aggregates/invitation.aggregate";
import { Location, type LocationState } from "../../../domain/aggregates/location.aggregate";
import { Membership, type MembershipState } from "../../../domain/aggregates/membership.aggregate";
import { MerchantVerification } from "../../../domain/aggregates/merchant-verification.aggregate";
import type { SuspensionAppeal } from "../../../domain/aggregates/suspension-appeal.aggregate";
import { Tenant, type TenantState } from "../../../domain/aggregates/tenant.aggregate";
import {
	AccessRequestPendingError,
	AlreadyMemberError,
	InvitePendingError,
	TenantAppealPendingError,
	TenantCustomerAlreadyBannedError,
	TenantSlugTakenError,
} from "../../../domain/errors/tenants.errors";
import type { PersistedLocation } from "../../../domain/repositories/location.repository";
import type { PersistedMembership } from "../../../domain/repositories/membership.repository";
import type { InviteTokenPort, IssuedInviteToken } from "../../ports/invite-tokens.port";
import type { KybFileDescriptor } from "../../ports/kyb-files.port";
import type { TenantAuditEntry } from "../../ports/tenant-audit.port";
import type { ResolvedTenantMember, TenantDirectoryPort } from "../../ports/tenant-directory.port";
import type { MerchantInviteEmail, TeamInviteEmail } from "../../ports/tenant-emails.port";
import type { TenantsScope } from "../../tenants-scope";

export const NOW: EpochMs = epochMs(1_792_368_000_000);
export const TENANT_ID = "0199a1b2-0000-7000-8000-000000000001";
export const OWNER_ID = "0199a1b2-0000-7000-8000-000000000002";
export const MEMBER_ID = "0199a1b2-0000-7000-8000-000000000003";
export const ADMIN_ID = "0199a1b2-0000-7000-8000-000000000009";
export const CLOCK: Clock = { now: (): EpochMs => NOW };
/** What the fake token port derives from a raw token (and issues): the hash is the raw token with this prefix. */
export const TOKEN_HASH_PREFIX = "hash:";

/** A signed-in user acting in `tenantId` (null: no tenant on the request), impersonated by `impersonatorUserId` when given. */
export function userActor(userId: string, tenantId: string | null = TENANT_ID, impersonatorUserId: string | null = null): ActorContext {
	return {
		kind: "user",
		userId,
		sessionId: "session-1",
		tenantId,
		isSuperAdmin: userId === ADMIN_ID,
		accessScope: "tenant",
		impersonatorUserId,
		request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
	};
}

/** Someone on a public route (onboarding, invite preview). */
export function anonymousActor(): ActorContext {
	return { kind: "anonymous", tenantId: null, request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null } };
}

/** Deterministic invitation tokens: `raw-N` hashes to `hash:raw-N`. */
export class FakeInviteTokens implements InviteTokenPort {
	private issued = 0;

	public issue(): IssuedInviteToken {
		this.issued += 1;
		const rawToken = `raw-${String(this.issued)}`;
		return { rawToken, tokenHash: this.hash(rawToken) };
	}

	public hash(rawToken: string): string {
		return `${TOKEN_HASH_PREFIX}${rawToken}`;
	}
}

/** The tenant slug the directory knows; any other route key is the uniform 404. */
export const TENANT_SLUG = "brew";

/**
 * Route-key resolution for one tenant (`brew`): every signed-in caller resolves as an active member of it, unless
 * told otherwise. Locations named in `inaccessibleLocationIds` are outside the caller's scope.
 */
export class FakeTenantDirectory implements TenantDirectoryPort {
	public readonly inaccessibleLocationIds = new Set<string>();

	public resolveTenantId(routeKey: string): Promise<string> {
		return routeKey === TENANT_SLUG ? Promise.resolve(TENANT_ID) : Promise.reject(new NotFoundError());
	}

	public resolveMember(actor: ActorContext, routeKey: string): Promise<ResolvedTenantMember> {
		if (routeKey !== TENANT_SLUG) {
			return Promise.reject(new NotFoundError());
		}
		const userId = actingUserId(actor) ?? "";
		return Promise.resolve({
			tenantId: TENANT_ID,
			slug: TENANT_SLUG,
			displayName: "Brew",
			userId,
			membership: {
				id: "0199a1b2-0000-7000-8000-0000000000aa",
				tenantId: TENANT_ID,
				userId,
				role: "OWNER",
				status: "ACTIVE",
				displayName: null,
				locationScopeType: "ALL_LOCATIONS",
				locationIds: [],
				createdAt: NOW,
				updatedAt: NOW,
			},
		});
	}

	public assertAccessibleLocation(_actor: ActorContext, _routeKey: string, locationId: string): Promise<void> {
		return this.inaccessibleLocationIds.has(locationId) ? Promise.reject(new NotFoundError()) : Promise.resolve();
	}
}

/**
 * Every repository and port of a {@link TenantsScope}, in memory: aggregates are kept as the instances the handler
 * saved, and every side effect (audit rows, emails, closures, events) is recorded for the test to read.
 */
export class TenancyStore {
	public readonly tenants = new Map<string, Tenant>();
	public readonly merchantCities = new Map<string, PilotCity>();
	public readonly verifications = new Map<string, MerchantVerification>();
	public readonly evidence = new Map<string, readonly string[]>();
	public readonly locations = new Map<string, Location>();
	public readonly closedLocationIds = new Set<string>();
	public readonly memberships = new Map<string, Membership>();
	public readonly leftMembershipIds = new Set<string>();
	public readonly invitations = new Map<string, Invitation>();
	public readonly invitationTokens = new Map<string, string>();
	public readonly accessRequests = new Map<string, AccessRequest>();
	public readonly appeals = new Map<string, SuspensionAppeal>();
	public readonly customerBans = new Map<string, CustomerBan>();
	public readonly files = new Map<string, KybFileDescriptor>();
	public readonly accounts = new Map<string, AccountProfile>();
	public readonly redemptions = new Map<string, RedemptionCustomer>();
	public readonly closures: LocationClosureRequest[] = [];
	public readonly removedScopesFor: string[] = [];
	public readonly lockedTenants: string[] = [];
	public readonly audit: TenantAuditEntry[] = [];
	public readonly teamInviteEmails: TeamInviteEmail[] = [];
	public readonly merchantInviteEmails: MerchantInviteEmail[] = [];
	public readonly renamedAccounts: { readonly userId: string; readonly fullName: string }[] = [];
	public readonly events = new TransactionalEventCollector();
	/** Set to make the next account creation lose to a concurrent registration. */
	public accountCreationRace = false;
	private sequence = 0;

	public readonly scope: TenantsScope = {
		tenants: {
			nextId: (): string => this.nextId("tenant"),
			allocateSlug: (displayName: string): Promise<string> => Promise.resolve(displayName.toLowerCase().replaceAll(" ", "-")),
			add: (tenant: Tenant): Promise<void> => {
				if ([...this.tenants.values()].some((existing) => existing.slug === tenant.slug)) {
					return Promise.reject(new TenantSlugTakenError());
				}
				this.tenants.set(tenant.id, tenant);
				return Promise.resolve();
			},
			findById: (tenantId: string): Promise<Tenant | null> => Promise.resolve(this.tenants.get(tenantId) ?? null),
			findByRouteKey: (routeKey: string): Promise<Tenant | null> =>
				Promise.resolve([...this.tenants.values()].find((tenant) => tenant.slug === routeKey || tenant.id === routeKey) ?? null),
			findMerchantCity: (tenantId: string): Promise<PilotCity | null> => Promise.resolve(this.merchantCities.get(tenantId) ?? null),
			save: (tenant: Tenant): Promise<void> => {
				this.tenants.set(tenant.id, tenant);
				return Promise.resolve();
			},
		},
		merchantVerifications: {
			getForUpdate: (tenantId: string): Promise<MerchantVerification | null> => Promise.resolve(this.verifications.get(tenantId) ?? null),
			activeEvidenceFileIds: (tenantId: string): Promise<readonly string[]> => Promise.resolve(this.evidence.get(tenantId) ?? []),
			save: (verification: MerchantVerification): Promise<void> => {
				const replaced = verification.pendingEvidenceFileIds;
				if (replaced !== null) {
					this.evidence.set(verification.tenantId, replaced);
				}
				this.verifications.set(verification.tenantId, verification);
				return Promise.resolve();
			},
		},
		locations: {
			nextId: (): string => this.nextId("location"),
			lockTenant: (tenantId: string): Promise<void> => {
				this.lockedTenants.push(tenantId);
				return Promise.resolve();
			},
			countPending: (tenantId: string): Promise<number> => Promise.resolve(this.liveLocations(tenantId).filter((location) => location.status === "PENDING_APPROVAL").length),
			countActiveAmong: (tenantId: string, locationIds: readonly string[]): Promise<number> => Promise.resolve(this.activeAmong(tenantId, locationIds).length),
			activeNamesAmong: (tenantId: string, locationIds: readonly string[]): Promise<readonly string[]> =>
				Promise.resolve(
					this.activeAmong(tenantId, locationIds)
						.map((location) => location.snapshot().name)
						.sort(),
				),
			findLive: (tenantId: string, locationId: string): Promise<Location | null> =>
				Promise.resolve(this.liveLocations(tenantId).find((location) => location.id === locationId) ?? null),
			findLivePrimary: (tenantId: string): Promise<Location | null> => Promise.resolve(this.liveLocations(tenantId).find((location) => location.isPrimary) ?? null),
			add: (location: Location): Promise<PersistedLocation> => Promise.resolve(this.keepLocation(location)),
			save: (location: Location): Promise<PersistedLocation> => Promise.resolve(this.keepLocation(location)),
			removeMemberScopes: (location: Location): Promise<number> => {
				this.removedScopesFor.push(location.id);
				return Promise.resolve([...this.memberships.values()].filter((membership) => !membership.scope.coversAllLocations && membership.scope.covers(location.id)).length);
			},
		},
		memberships: {
			nextId: (): string => this.nextId("membership"),
			existsLive: (tenantId: string, userId: string): Promise<boolean> => Promise.resolve(this.liveMembership(tenantId, userId) !== undefined),
			getLiveForUpdate: (tenantId: string, membershipId: string): Promise<Membership | null> =>
				Promise.resolve(this.liveMemberships(tenantId).find((membership) => membership.id === membershipId) ?? null),
			getOwnLiveForUpdate: (tenantId: string, userId: string): Promise<Membership | null> => Promise.resolve(this.liveMembership(tenantId, userId) ?? null),
			getOwnActiveForUpdate: (tenantId: string, userId: string): Promise<Membership | null> => {
				const membership = this.liveMembership(tenantId, userId);
				return Promise.resolve(membership?.status === "ACTIVE" ? membership : null);
			},
			add: (membership: Membership, duplicateMessage: string): Promise<void> => {
				if (this.liveMembership(membership.tenantId, membership.userId) !== undefined) {
					return Promise.reject(new AlreadyMemberError(duplicateMessage));
				}
				this.memberships.set(membership.id, membership);
				return Promise.resolve();
			},
			save: (membership: Membership): Promise<PersistedMembership> => {
				if (membership.changes.some((change) => change.kind === "left")) {
					this.leftMembershipIds.add(membership.id);
				}
				this.memberships.set(membership.id, membership);
				return Promise.resolve({
					id: membership.id,
					tenantId: membership.tenantId,
					userId: membership.userId,
					role: membership.role,
					status: membership.status,
					displayName: membership.displayName,
					scopeRows: membership.scope.toRows(),
					createdAt: NOW,
					updatedAt: NOW,
				});
			},
		},
		invitations: {
			nextId: (): string => this.nextId("invitation"),
			findPendingTeamInviteByTokenHash: (tokenHash: string): Promise<Invitation | null> => Promise.resolve(this.inviteByToken(tokenHash, "TEAM_MEMBER", "PENDING")),
			findPendingTeamInvite: (tenantId: string, invitationId: string): Promise<Invitation | null> => {
				const invitation = this.invitations.get(invitationId);
				return Promise.resolve(invitation?.tenantId === tenantId && invitation.kind === "TEAM_MEMBER" && invitation.currentStatus === "PENDING" ? invitation : null);
			},
			findPendingTeamInviteByEmail: (tenantId: string, email: string): Promise<Invitation | null> =>
				Promise.resolve(
					[...this.invitations.values()].find(
						(invitation) => invitation.tenantId === tenantId && invitation.email === email && invitation.kind === "TEAM_MEMBER" && invitation.currentStatus === "PENDING",
					) ?? null,
				),
			findPendingOnboardingInviteByTokenHash: (tokenHash: string): Promise<Invitation | null> =>
				Promise.resolve(this.inviteByToken(tokenHash, "PLATFORM_ONBOARDING", "PENDING")),
			findAcceptedOnboardingInviteByTokenHash: (tokenHash: string): Promise<Invitation | null> =>
				Promise.resolve(this.inviteByToken(tokenHash, "PLATFORM_ONBOARDING", "ACCEPTED")),
			add: (invitation: Invitation): Promise<void> => {
				const duplicate = [...this.invitations.values()].some(
					(existing) => existing.tenantId === invitation.tenantId && existing.email === invitation.email && existing.currentStatus === "PENDING",
				);
				if (duplicate) {
					return Promise.reject(new InvitePendingError());
				}
				const change = invitation.pendingChange;
				if (change?.kind === "issued") {
					this.invitationTokens.set(change.tokenHash, invitation.id);
				}
				this.invitations.set(invitation.id, invitation);
				return Promise.resolve();
			},
			save: (invitation: Invitation): Promise<void> => {
				this.invitations.set(invitation.id, invitation);
				return Promise.resolve();
			},
		},
		accessRequests: {
			nextId: (): string => this.nextId("access-request"),
			hasPending: (tenantId: string, userId: string): Promise<boolean> =>
				Promise.resolve(
					[...this.accessRequests.values()].some((request) => request.tenantId === tenantId && request.requesterUserId === userId && request.currentStatus === "PENDING"),
				),
			findInTenant: (tenantId: string, accessRequestId: string): Promise<AccessRequest | null> => {
				const request = this.accessRequests.get(accessRequestId);
				return Promise.resolve(request?.tenantId === tenantId ? request : null);
			},
			add: (request: AccessRequest): Promise<AccessRequestState> => {
				const pending = [...this.accessRequests.values()].some(
					(existing) => existing.tenantId === request.tenantId && existing.requesterUserId === request.requesterUserId && existing.currentStatus === "PENDING",
				);
				if (pending) {
					return Promise.reject(new AccessRequestPendingError());
				}
				this.accessRequests.set(request.id, request);
				return Promise.resolve({
					id: request.id,
					tenantId: request.tenantId,
					userId: request.requesterUserId,
					status: request.currentStatus,
					message: request.message,
					createdAt: NOW,
				});
			},
			save: (request: AccessRequest): Promise<void> => {
				this.accessRequests.set(request.id, request);
				return Promise.resolve();
			},
		},
		appeals: {
			nextId: (): string => this.nextId("appeal"),
			add: (appeal: SuspensionAppeal): Promise<void> => {
				if ([...this.appeals.values()].some((existing) => existing.tenantId === appeal.tenantId && existing.status === "PENDING")) {
					return Promise.reject(new TenantAppealPendingError());
				}
				this.appeals.set(appeal.id, appeal);
				return Promise.resolve();
			},
			findPendingForUpdate: (tenantId: string): Promise<SuspensionAppeal | null> =>
				Promise.resolve([...this.appeals.values()].find((appeal) => appeal.tenantId === tenantId && appeal.status === "PENDING") ?? null),
			findForUpdate: (tenantId: string, appealId: string): Promise<SuspensionAppeal | null> => {
				const appeal = this.appeals.get(appealId);
				return Promise.resolve(appeal?.tenantId === tenantId ? appeal : null);
			},
			save: (appeal: SuspensionAppeal): Promise<void> => {
				this.appeals.set(appeal.id, appeal);
				return Promise.resolve();
			},
		},
		kybFiles: {
			describe: (fileIds: readonly string[]): Promise<readonly KybFileDescriptor[]> =>
				Promise.resolve(fileIds.flatMap((fileId) => [this.files.get(fileId)].filter((file) => file !== undefined))),
		},
		accounts: {
			findAccountIdByEmail: (email: string): Promise<string | null> => Promise.resolve([...this.accounts.values()].find((account) => account.email === email)?.userId ?? null),
			createAccount: (account: NewAccount): Promise<CreatedAccount> => {
				if (this.accountCreationRace || [...this.accounts.values()].some((existing) => existing.email === account.email)) {
					return Promise.resolve({ kind: "email_taken" });
				}
				const userId = this.nextId("user");
				this.accounts.set(userId, { userId, email: account.email, fullName: account.fullName });
				return Promise.resolve({ kind: "created", userId });
			},
			listProfiles: (userIds: readonly string[]): Promise<readonly AccountProfile[]> =>
				Promise.resolve(userIds.flatMap((userId) => [this.accounts.get(userId)].filter((profile) => profile !== undefined))),
			renameAccount: (userId: string, fullName: string): Promise<void> => {
				this.renamedAccounts.push({ userId, fullName });
				return Promise.resolve();
			},
		},
		locationClosure: {
			closeLocation: (request: LocationClosureRequest): Promise<LocationClosureResult> => {
				this.closures.push(request);
				return Promise.resolve({ terminalsRemoved: 1, apiKeysRevoked: 2 });
			},
		},
		redemptionCustomers: {
			findRedemptionCustomer: (_grant: MerchantAccessGrant, redemptionId: string): Promise<RedemptionCustomer | null> =>
				Promise.resolve(this.redemptions.get(redemptionId) ?? null),
		},
		customerBans: {
			nextId: (): string => this.nextId("ban"),
			add: (ban: CustomerBan): Promise<void> => {
				const active = [...this.customerBans.values()].some(
					(existing) => existing.tenantId === ban.tenantId && existing.customerUserId === ban.customerUserId && existing.lift === null,
				);
				if (active) {
					return Promise.reject(new TenantCustomerAlreadyBannedError());
				}
				this.customerBans.set(ban.id, ban);
				return Promise.resolve();
			},
			findActiveForUpdate: (tenantId: string, banId: string): Promise<CustomerBan | null> => {
				const ban = this.customerBans.get(banId);
				return Promise.resolve(ban?.tenantId === tenantId && ban.lift === null ? ban : null);
			},
			save: (ban: CustomerBan): Promise<void> => {
				this.customerBans.set(ban.id, ban);
				return Promise.resolve();
			},
		},
		audit: {
			record: (entry: TenantAuditEntry): Promise<void> => {
				this.audit.push(entry);
				return Promise.resolve();
			},
		},
		emails: {
			sendTeamInvite: (email: TeamInviteEmail): Promise<void> => {
				this.teamInviteEmails.push(email);
				return Promise.resolve();
			},
			sendMerchantInvite: (email: MerchantInviteEmail): Promise<void> => {
				this.merchantInviteEmails.push(email);
				return Promise.resolve();
			},
		},
		events: this.events,
	};

	public readonly uow: InMemoryUnitOfWork<TenantsScope> = new InMemoryUnitOfWork<TenantsScope>(this.scope);

	// ── Seeding ──────────────────────────────────────────────────────────────

	public seedTenant(state: Partial<TenantState> = {}, city: PilotCity | null = "KUALA_LUMPUR"): Tenant {
		const tenant = Tenant.rehydrate({ id: TENANT_ID, slug: "brew", displayName: "Brew", lifecycleState: "ACTIVE", deletionGraceEndsAt: null, ...state });
		this.tenants.set(tenant.id, tenant);
		if (city !== null) {
			this.merchantCities.set(tenant.id, city);
		}
		return tenant;
	}

	public seedVerification(kybStatus: string, tenantId: string = TENANT_ID): MerchantVerification {
		const verification = MerchantVerification.rehydrate({ tenantId, kybStatus });
		this.verifications.set(tenantId, verification);
		return verification;
	}

	public seedLocation(state: Partial<LocationState> = {}): Location {
		const location = Location.rehydrate({
			id: this.nextId("location"),
			tenantId: TENANT_ID,
			name: "Bukit Bintang",
			addressText: "12 Jalan Bintang",
			city: "KUALA_LUMPUR",
			contactPhone: null,
			status: "ACTIVE",
			rejectionReason: null,
			isPrimary: false,
			requestedByUserId: null,
			reviewedByUserId: null,
			reviewedAt: null,
			...state,
		});
		this.locations.set(location.id, location);
		return location;
	}

	public seedMembership(state: Partial<MembershipState> = {}): Membership {
		const membership = Membership.rehydrate({
			id: this.nextId("membership"),
			tenantId: TENANT_ID,
			userId: MEMBER_ID,
			role: "CASHIER",
			status: "ACTIVE",
			displayName: null,
			scopeRows: [{ scopeType: "ALL_LOCATIONS", locationId: null }],
			...state,
		});
		this.memberships.set(membership.id, membership);
		return membership;
	}

	/** A stored invitation whose token is `rawToken` (hashed as the fake token port does). */
	public seedInvitation(rawToken: string, state: Partial<InvitationState> = {}): Invitation {
		const invitation = Invitation.rehydrate({
			id: this.nextId("invitation"),
			tenantId: TENANT_ID,
			email: "invitee@example.com",
			kind: "TEAM_MEMBER",
			status: "PENDING",
			intendedRole: "CASHIER",
			locationScopeType: "ALL_LOCATIONS",
			locationIds: [],
			expiresAt: epochMs(NOW + 1),
			acceptedByUserId: null,
			acceptedAt: null,
			documentsSubmittedAt: null,
			...state,
		});
		this.invitations.set(invitation.id, invitation);
		this.invitationTokens.set(`${TOKEN_HASH_PREFIX}${rawToken}`, invitation.id);
		return invitation;
	}

	public seedAccessRequest(userId: string, status = "PENDING"): AccessRequest {
		const request = AccessRequest.rehydrate({ id: this.nextId("access-request"), tenantId: TENANT_ID, userId, status, message: null, createdAt: NOW });
		this.accessRequests.set(request.id, request);
		return request;
	}

	public seedAccount(email: string, fullName = "Existing Person"): string {
		const userId = this.nextId("user");
		this.accounts.set(userId, { userId, email, fullName });
		return userId;
	}

	public seedFile(file: Partial<KybFileDescriptor> & Pick<KybFileDescriptor, "id">): KybFileDescriptor {
		const descriptor: KybFileDescriptor = {
			category: "MERCHANT_KYB",
			tenantId: TENANT_ID,
			uploadedById: OWNER_ID,
			status: "READY",
			scanStatus: "CLEAN",
			originalName: "certificate.pdf",
			mimeType: "application/pdf",
			sizeBytes: 1024,
			createdAt: NOW,
			...file,
		};
		this.files.set(descriptor.id, descriptor);
		return descriptor;
	}

	/** The audit actions recorded so far, in order. */
	public auditActions(): readonly string[] {
		return this.audit.map((entry) => entry.action);
	}

	// ── Internals ────────────────────────────────────────────────────────────

	private nextId(prefix: string): string {
		this.sequence += 1;
		return `${prefix}-${String(this.sequence)}`;
	}

	private liveLocations(tenantId: string): Location[] {
		return [...this.locations.values()].filter((location) => location.tenantId === tenantId && !this.closedLocationIds.has(location.id));
	}

	private activeAmong(tenantId: string, locationIds: readonly string[]): Location[] {
		return this.liveLocations(tenantId).filter((location) => locationIds.includes(location.id) && location.status === "ACTIVE");
	}

	private keepLocation(location: Location): PersistedLocation {
		const snapshot = location.snapshot();
		if (snapshot.closure !== null) {
			this.closedLocationIds.add(location.id);
		}
		this.locations.set(location.id, location);
		return { ...snapshot, code: `LOC-${location.id}`, createdAt: NOW, updatedAt: NOW };
	}

	private liveMemberships(tenantId: string): Membership[] {
		return [...this.memberships.values()].filter((membership) => membership.tenantId === tenantId && !this.leftMembershipIds.has(membership.id));
	}

	private liveMembership(tenantId: string, userId: string): Membership | undefined {
		return this.liveMemberships(tenantId).find((membership) => membership.userId === userId);
	}

	private inviteByToken(tokenHash: string, kind: string, status: string): Invitation | null {
		const invitation = this.invitations.get(this.invitationTokens.get(tokenHash) ?? "");
		return invitation?.kind === kind && invitation.currentStatus === status ? invitation : null;
	}
}
