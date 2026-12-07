// ============================================
// router.ts - Typed API router (tRPC-flavoured, REST under the hood)
// ============================================
// Pure module (zod schemas + plain procedure definitions — no hooks, no browser or Node APIs), deliberately NOT marked
// "use client": the same router is used by client screens for data fetching (the `./react` entry builds a client
// router from it), by the web SSR prefetch (`@workspace/client`'s `server-api.ts` builds a caller from it) and by the
// mobile app, so the definitions must be callable everywhere.
//
// The model is tRPC-like: every leaf is a procedure with a SINGLE typed input (zod-validated) and a typed response.
// "But not exactly tRPC": the transport is plain REST — the input maps onto a URL (path params + query string for GET,
// path params + JSON body for mutations) instead of a procedure-call envelope. `resolveRequest` is the single
// serializer shared by the client transport and the server prefetch pipeline.
//
// **Built from the contract (plan F-01).** The route contract (method + path + input schema + response envelope) lives
// in `@workspace/shared` (`apiContract`), and `routerFromContract` turns every leaf into a procedure: a GET becomes a
// query keyed by its path, any other method a mutation, a file download is left out. So adding a route is adding one
// contract leaf (+ one pipe in the API controller) — no edit here. This file lists only what the client does
// differently: a query whose cache scope groups data on purpose (every tenant query under `["tenant", slug]`, every
// pull request under its scope, …), a procedure with a fixed header, and the contract branches the browser never calls.
// The query-key snapshot (`__tests__/router-query-keys.test.ts`) pins every key.
//
// **Design:** this module is a Facade over `router-model` (the definition model), `router-request` (serialization) and
// `router-from-contract` (the builder): every name callers imported from here before the split is re-exported, so no
// import moves.

import { apiContract, clientTypeHeader, type DataValue } from "@workspace/shared";

import { defineMutation, defineQuery, type ApiQueryKey } from "./router-model";
import { omitFromRouter, routerFromContract } from "./router-from-contract";

export {
	assertCompleteRouterTree,
	defineMutation,
	defineQuery,
	eachRouterEntry,
	isErasedProcedureDef,
	isRouterSubtree,
	mapRouterTree,
	type ApiQueryKey,
	type ErasedMutationDef,
	type ErasedProcedureDef,
	type ErasedQueryDef,
	type MappedRouterTree,
	type MutationDef,
	type MutationOptions,
	type ProcedureBaseOptions,
	type ProcedureDef,
	type QueryDef,
	type QueryOptions,
	type RouterTree,
	type RouterTreeMapper,
	type RouterTreeValue,
	type ScopedQueryDef,
} from "./router-model";
export { assertRouterFromContract, omitFromRouter, pathKeyOf, routerFromContract, RouterOmission, type RouterFromContract } from "./router-from-contract";
export { resolveRequest, type ResolvedRequest, type ResolveRequestOptions } from "./router-request";

// ── Cache scopes ───────────────────────────────────────────────────────────
//
// Every query key is `[...scope, input]`: a SCOPE (the resource the data belongs to, e.g. `["tenant", tenantSlug,
// "kyb"]`) followed by the WHOLE parsed input. Code outside this module never writes a key by hand: it invalidates
// with `apiRouter.<…>.scopeKey(…)` (or `queryKey(input)` for one exact entry). The lint config rejects array literals
// as cache keys (docs/technical/tooling/oxlint.md).

/** A scope's fields. The index signature keeps every scope assignable to `SerializableInput` (a scope is a slice of a query's input). */
type ScopeFields = Readonly<Record<string, DataValue | undefined>>;

/** Scope of every tenant-owned resource. */
export interface TenantScope extends ScopeFields {
	readonly tenantSlug: string;
}

/** Scope of one admin-managed tenant. */
export interface AdminTenantScope extends ScopeFields {
	readonly tenantId: string;
}

/** Scope of one configured GitHub repository. */
export interface GithubRepositoryScope extends ScopeFields {
	readonly owner: string;
	readonly repository: string;
}

/** Scope of one pull request: every view of it nests under this, so one invalidation reloads them all. */
export interface GithubPullRequestScope extends ScopeFields {
	readonly owner: string;
	readonly repository: string;
	readonly number: number;
}

/** The cache root of every kanban query (`["kanban", …]`): invalidate it after a board change. */
export const KANBAN_QUERY_ROOT = "kanban";

/** The cache root of every operations-console query (`["operations", …]`). */
export const OPERATIONS_QUERY_ROOT = "operations";

/** The cache root of the caller's own notification queries (`["notifications", …]`): the live stream invalidates it. */
export const NOTIFICATIONS_QUERY_ROOT = "notifications";

/** The cache root of platform staff's notification queries (`["notifications-admin", …]`). */
export const NOTIFICATIONS_ADMIN_QUERY_ROOT = "notifications-admin";

/** The fields a kanban board query's cache scope reads: which of the two boards. */
export interface KanbanBoardScope extends ScopeFields {
	readonly board: string;
}

/** The fields a kanban task query's cache scope reads. */
export interface KanbanTaskScope extends ScopeFields {
	readonly taskId: string;
}

/** The fields a kanban attachment query's cache scope reads. */
export interface KanbanAttachmentScope extends KanbanTaskScope {
	readonly attachmentId: string;
}

/** First element of every pull-request query key: invalidating it reloads every pull-request view (after linking or unlinking). */
export const GITHUB_PULL_REQUESTS_QUERY_ROOT = "github-pull-requests";

/**
 * The prefix of every pull-request key — invalidate it after the token is linked, replaced or removed.
 *
 * **How to use:** `queryClient.invalidateQueries({ queryKey: githubPullRequestsRootKey() })`.
 * **Where to use:** the GitHub link / unlink flows.
 * **Design:** a key factory (the lint config forbids hand-written key arrays outside this module).
 */
export function githubPullRequestsRootKey(): ApiQueryKey {
	return [GITHUB_PULL_REQUESTS_QUERY_ROOT];
}

/**
 * The key of one repository's live-update status — set it from a turn-on/off answer. Names are compared as GitHub
 * does, ignoring case.
 *
 * **How to use:** `queryClient.setQueryData(githubLiveUpdatesKey(owner, repo), answer)`.
 * **Where to use:** the live-updates toggle.
 * **Design:** a key factory nested under the pull-request root (one invalidation covers it).
 */
export function githubLiveUpdatesKey(owner: string, repository: string): ApiQueryKey {
	return [...githubPullRequestsRootKey(), "live-updates", owner.toLowerCase(), repository.toLowerCase()];
}

/**
 * The key prefix shared by every view of one pull request — invalidate it after that pull request changes.
 *
 * **How to use:** `queryClient.invalidateQueries({ queryKey: githubPullRequestScopeKey({ owner, repository, number }) })`.
 * **Where to use:** pull-request writes (review, merge, comment).
 * **Design:** a key factory; every view's scope is built from it (DRY).
 */
export function githubPullRequestScopeKey({ owner, repository, number }: GithubPullRequestScope): ApiQueryKey {
	return [GITHUB_PULL_REQUESTS_QUERY_ROOT, "pull", owner, repository, number];
}

/**
 * A scope that reads only a tenant's slug: `["tenant", slug, ...rest]`.
 *
 * **Design:** a scope factory, so every tenant query sits under `["tenant", slug]` (one invalidation per tenant).
 */
function tenantScope(...rest: readonly string[]): (scope: TenantScope) => ApiQueryKey {
	return ({ tenantSlug }: TenantScope): ApiQueryKey => ["tenant", tenantSlug, ...rest];
}

/**
 * A scope that reads nothing: a fixed key.
 *
 * **Design:** a scope factory for queries whose cache is not split by input.
 */
function fixedScope(...key: readonly string[]): () => ApiQueryKey {
	return (): ApiQueryKey => key;
}

// ── The router ─────────────────────────────────────────────────────────────
// Every leaf of `apiContract` is a procedure unless listed below. Only the client's own choices are here.

export const apiRouter = routerFromContract(apiContract, {
	auth: {
		/** The caller's signed-in devices, every page: invalidate `scopeKey(undefined)` after revoking one. */
		sessions: defineQuery(apiContract.auth.sessions, { scope: fixedScope("auth", "sessions") }),
		/** "Who am I + when does my token expire" — under `["auth"]` with the rest of the session's own data. */
		sessionStatus: defineQuery(apiContract.auth.sessionStatus, { scope: fixedScope("auth", "session-status") }),
		/**
		 * Admin login — its own endpoint (the panel's sign-in gate). Every procedure already carries the calling app's
		 * `X-Client-Type` (`mergeProcedureHeaders` appends it last, so nothing overrides it), which is what isolates each
		 * app's cookies — so the merchant and admin sign-ins use the same procedures as web (plan item F-02).
		 */
		adminLogin: defineMutation(apiContract.auth.adminLogin, { baseOptions: { headers: clientTypeHeader("admin") } }),
		twoFactorBackupCodesRemaining: defineQuery(apiContract.auth.twoFactorBackupCodesRemaining, { scope: fixedScope("auth", "2fa-backup-codes-remaining") }),
		/** The sign-in providers this deployment offers (@kit/social-sign-in), in button order. */
		socialProviders: defineQuery(apiContract.auth.socialProviders, { scope: fixedScope("auth", "social-providers") }),
		/** The caller's linked provider accounts — invalidate this scope after linking or unlinking one. */
		socialIdentities: defineQuery(apiContract.auth.socialIdentities, { scope: fixedScope("auth", "social-identities") }),
		/** The native apps allowed to use this site's passkeys (the web app's `/.well-known/` files). */
		passkeyAppAssociations: defineQuery(apiContract.auth.passkeyAppAssociations, { scope: fixedScope("auth", "passkey-app-associations") }),
		mfaRecoveryStatus: defineQuery(apiContract.auth.mfaRecoveryStatus, { scope: fixedScope("auth", "mfa-recovery-status") }),
		adminMfaRecoveryRequests: defineQuery(apiContract.auth.adminMfaRecoveryRequests, { scope: fixedScope("auth", "admin-mfa-recovery-requests") }),
		adminUsers: defineQuery(apiContract.auth.adminUsers, { scope: fixedScope("auth", "admin-users") }),
		adminUserDetail: defineQuery(apiContract.auth.adminUserDetail, { scope: ({ userId }: { readonly userId: string }): ApiQueryKey => ["auth", "admin-user", userId] }),
	},

	// Every GitHub key starts with `repositories`' scope, so invalidating that one scope reloads the list and every repository view.
	github: {
		repositorySummary: defineQuery(apiContract.github.repositorySummary, {
			scope: ({ owner, repository }: GithubRepositoryScope): ApiQueryKey => ["github", "repositories", owner, repository, "summary"],
		}),
		/** One page per cursor — the cursor is part of the input, so each page is its own cache entry. */
		repositoryCommits: defineQuery(apiContract.github.repositoryCommits, {
			scope: ({ owner, repository }: GithubRepositoryScope): ApiQueryKey => ["github", "repositories", owner, repository, "commits"],
		}),
		/** A commit never changes, so its key is its sha — nested under the repository like every other view. */
		repositoryCommit: defineQuery(apiContract.github.repositoryCommit, {
			scope: ({ owner, repository }: GithubRepositoryScope): ApiQueryKey => ["github", "repositories", owner, repository, "commit"],
		}),
		repositoryContributors: defineQuery(apiContract.github.repositoryContributors, {
			scope: ({ owner, repository }: GithubRepositoryScope): ApiQueryKey => ["github", "repositories", owner, repository, "contributors"],
		}),
	},

	// Every pull-request key starts with ["github-pull-requests"]: unlinking (or linking another account) invalidates that one scope.
	// Writes go to GitHub as the linked account: send them with `useIdempotentMutation` so a retry never posts twice.
	githubPullRequests: {
		/** The caller's GitHub link (or `off`). */
		account: defineQuery(apiContract.githubPullRequests.account, { scope: fixedScope(GITHUB_PULL_REQUESTS_QUERY_ROOT, "account") }),
		/** One page per filter, state and cursor (each its own cache entry). */
		list: defineQuery(apiContract.githubPullRequests.list, { scope: fixedScope(GITHUB_PULL_REQUESTS_QUERY_ROOT, "list") }),
		detail: defineQuery(apiContract.githubPullRequests.detail, { scope: (scope: GithubPullRequestScope): ApiQueryKey => [...githubPullRequestScopeKey(scope), "detail"] }),
		timeline: defineQuery(apiContract.githubPullRequests.timeline, {
			scope: (scope: GithubPullRequestScope): ApiQueryKey => [...githubPullRequestScopeKey(scope), "timeline"],
		}),
		commits: defineQuery(apiContract.githubPullRequests.commits, { scope: (scope: GithubPullRequestScope): ApiQueryKey => [...githubPullRequestScopeKey(scope), "commits"] }),
		/** The merge box (checks, conflicts) — under the pull request's scope, so a refresh or a write reloads it too. */
		status: defineQuery(apiContract.githubPullRequests.status, { scope: (scope: GithubPullRequestScope): ApiQueryKey => [...githubPullRequestScopeKey(scope), "status"] }),
		/** One commit of the pull request with its diff — under the pull request's scope, so a refresh of it reloads this too. */
		commit: defineQuery(apiContract.githubPullRequests.commit, { scope: (scope: GithubPullRequestScope): ApiQueryKey => [...githubPullRequestScopeKey(scope), "commit"] }),
		files: defineQuery(apiContract.githubPullRequests.files, { scope: (scope: GithubPullRequestScope): ApiQueryKey => [...githubPullRequestScopeKey(scope), "files"] }),
		reviewThreads: defineQuery(apiContract.githubPullRequests.reviewThreads, {
			scope: (scope: GithubPullRequestScope): ApiQueryKey => [...githubPullRequestScopeKey(scope), "review-threads"],
		}),
		liveUpdates: defineQuery(apiContract.githubPullRequests.liveUpdates, {
			scope: ({ owner, repository }: { readonly owner: string; readonly repository: string }): ApiQueryKey => githubLiveUpdatesKey(owner, repository),
		}),
		/** A comment's saved versions — keyed by its node id. */
		contentEdits: defineQuery(apiContract.githubPullRequests.contentEdits, {
			scope: ({ nodeId }: { readonly nodeId: string }): ApiQueryKey => [GITHUB_PULL_REQUESTS_QUERY_ROOT, "edits", nodeId],
		}),
	},

	admin: {
		roles: { list: defineQuery(apiContract.admin.roles.list, { scope: fixedScope("admin", "roles", "list") }) },
		permissions: { list: defineQuery(apiContract.admin.permissions.list, { scope: fixedScope("admin", "permissions", "list") }) },
	},

	// ── Global HTTP audit trail, the audit log's timeline, row-level data changes, received webhooks (admin viewers) ──
	auditLogs: {
		list: defineQuery(apiContract.auditLogs.list, { scope: fixedScope("audit-logs", "list") }),
		detail: defineQuery(apiContract.auditLogs.detail, { scope: ({ id }: { readonly id: string }): ApiQueryKey => ["audit-logs", "detail", id] }),
	},
	auditTrail: { list: defineQuery(apiContract.auditTrail.list, { scope: fixedScope("audit-trail", "list") }) },
	dataChanges: {
		list: defineQuery(apiContract.dataChanges.list, { scope: fixedScope("data-changes", "list") }),
		detail: defineQuery(apiContract.dataChanges.detail, { scope: ({ id }: { readonly id: string }): ApiQueryKey => ["data-changes", "detail", id] }),
	},
	receivedWebhooks: {
		list: defineQuery(apiContract.receivedWebhooks.list, { scope: fixedScope("received-webhooks", "list") }),
		detail: defineQuery(apiContract.receivedWebhooks.detail, { scope: ({ id }: { readonly id: string }): ApiQueryKey => ["received-webhooks", "detail", id] }),
	},

	// ── Docs publishing (Operations console, ADR 084) ──
	docsPublishing: {
		overview: defineQuery(apiContract.docsPublishing.overview, { scope: fixedScope("docs-publishing", "overview") }),
		runs: defineQuery(apiContract.docsPublishing.runs, { scope: fixedScope("docs-publishing", "runs") }),
		run: defineQuery(apiContract.docsPublishing.run, { scope: ({ id }: { readonly id: string }): ApiQueryKey => ["docs-publishing", "run", id] }),
	},

	// ── Email template previews and the email log ──
	email: {
		previewList: defineQuery(apiContract.email.previewList, { scope: fixedScope("email", "preview-list") }),
		/** Preview detail for one template key. */
		previewDetail: defineQuery(apiContract.email.previewDetail, { scope: fixedScope("email", "preview-detail") }),
		/** Every email-log list page — `scopeKey(undefined)` refetches them all (the SSE live view does). */
		logList: defineQuery(apiContract.email.logList, { scope: fixedScope("email", "log-list") }),
	},

	rewards: {
		list: defineQuery(apiContract.rewards.list, { scope: fixedScope("rewards", "list") }),
		detail: defineQuery(apiContract.rewards.detail, { scope: ({ rewardId }: { readonly rewardId: string }): ApiQueryKey => ["rewards", "detail", rewardId] }),
	},
	claims: {
		list: defineQuery(apiContract.claims.list, { scope: fixedScope("claims", "list") }),
		/** One of the caller's own claims — the wallet QR page's server-prefetched read model (never carries codes). */
		get: defineQuery(apiContract.claims.get, { scope: ({ claimId }: { readonly claimId: string }): ApiQueryKey => ["claims", "detail", claimId] }),
	},

	/**
	 * The caller's own inbox, preferences and push devices (ADR 070). The live stream invalidates `inbox.scopeKey()`,
	 * which covers the list and the unread count.
	 */
	notifications: {
		inbox: defineQuery(apiContract.notifications.inbox, { scope: fixedScope(NOTIFICATIONS_QUERY_ROOT, "inbox") }),
		/** Nested under the inbox scope: invalidating `inbox.scopeKey()` refreshes the badge too. */
		unreadCount: defineQuery(apiContract.notifications.unreadCount, { scope: fixedScope(NOTIFICATIONS_QUERY_ROOT, "inbox", "unread-count") }),
		/** Every tenant's preferences at once: `scopeKey(undefined)` refreshes them all after a change. */
		preferences: defineQuery(apiContract.notifications.preferences, { scope: fixedScope(NOTIFICATIONS_QUERY_ROOT, "preferences") }),
	},
	/** Platform staff: delivery log, catalog, suppressions, providers, broadcasts and their reports (ADR 070, 073). */
	notificationsAdmin: {
		deliveries: defineQuery(apiContract.notificationsAdmin.deliveries, { scope: fixedScope(NOTIFICATIONS_ADMIN_QUERY_ROOT, "deliveries") }),
		catalog: defineQuery(apiContract.notificationsAdmin.catalog, { scope: fixedScope(NOTIFICATIONS_ADMIN_QUERY_ROOT, "catalog") }),
		previewType: defineQuery(apiContract.notificationsAdmin.previewType, {
			scope: ({ key }: { readonly key: string }): ApiQueryKey => [NOTIFICATIONS_ADMIN_QUERY_ROOT, "catalog", key, "preview"],
		}),
		suppressions: defineQuery(apiContract.notificationsAdmin.suppressions, { scope: fixedScope(NOTIFICATIONS_ADMIN_QUERY_ROOT, "suppressions") }),
		providers: defineQuery(apiContract.notificationsAdmin.providers, { scope: fixedScope(NOTIFICATIONS_ADMIN_QUERY_ROOT, "providers") }),
		broadcasts: defineQuery(apiContract.notificationsAdmin.broadcasts, { scope: fixedScope(NOTIFICATIONS_ADMIN_QUERY_ROOT, "broadcasts") }),
		broadcast: defineQuery(apiContract.notificationsAdmin.broadcast, {
			scope: ({ broadcastId }: { readonly broadcastId: string }): ApiQueryKey => [NOTIFICATIONS_ADMIN_QUERY_ROOT, "broadcasts", broadcastId],
		}),
		broadcastReports: defineQuery(apiContract.notificationsAdmin.broadcastReports, { scope: fixedScope(NOTIFICATIONS_ADMIN_QUERY_ROOT, "broadcast-reports") }),
	},
	/** A tenant's own delivery log and broadcasts (ADR 070, 073); keyed under `["tenant", slug, "notifications"]`. */
	tenantNotifications: {
		deliveries: defineQuery(apiContract.tenantNotifications.deliveries, { scope: tenantScope("notifications", "deliveries") }),
		broadcasts: defineQuery(apiContract.tenantNotifications.broadcasts, { scope: tenantScope("notifications", "broadcasts") }),
		broadcast: defineQuery(apiContract.tenantNotifications.broadcast, {
			scope: ({ tenantSlug, broadcastId }: TenantScope & { readonly broadcastId: string }): ApiQueryKey => ["tenant", tenantSlug, "notifications", "broadcasts", broadcastId],
		}),
		broadcastAllowance: defineQuery(apiContract.tenantNotifications.broadcastAllowance, { scope: tenantScope("notifications", "broadcast-allowance") }),
		broadcastCustomers: defineQuery(apiContract.tenantNotifications.broadcastCustomers, { scope: tenantScope("notifications", "customers") }),
	},

	/**
	 * Feature flags v2 (ADR 087). `bundle` is every app's: the caller's evaluated values, keyed by app and store, so
	 * switching store re-evaluates; the live stream invalidates `["feature-flags", "bundle"]`. The rest is the
	 * console's (flags, configs, groups, experiments, rule promotion), all under `["admin", "releases"]`.
	 */
	featureFlags: {
		bundle: defineQuery(apiContract.featureFlags.bundle, {
			scope: ({ app, tenantId, locationId }: { readonly app: string; readonly tenantId?: string | undefined; readonly locationId?: string | undefined }): ApiQueryKey => [
				"feature-flags",
				"bundle",
				app,
				tenantId ?? "",
				locationId ?? "",
			],
		}),
		list: defineQuery(apiContract.featureFlags.list, { scope: fixedScope("admin", "releases", "flags") }),
		environment: defineQuery(apiContract.featureFlags.environment, { scope: fixedScope("admin", "releases", "environment") }),
		subjects: defineQuery(apiContract.featureFlags.subjects, { scope: fixedScope("admin", "releases", "subjects") }),
		detail: defineQuery(apiContract.featureFlags.detail, { scope: ({ key }: { readonly key: string }): ApiQueryKey => ["admin", "releases", "flags", key] }),
		revisions: defineQuery(apiContract.featureFlags.revisions, {
			scope: ({ key }: { readonly key: string }): ApiQueryKey => ["admin", "releases", "flags", key, "revisions"],
		}),
		configs: defineQuery(apiContract.featureFlags.configs, { scope: fixedScope("admin", "releases", "configs") }),
		config: defineQuery(apiContract.featureFlags.config, { scope: ({ key }: { readonly key: string }): ApiQueryKey => ["admin", "releases", "configs", key] }),
		configRevisions: defineQuery(apiContract.featureFlags.configRevisions, {
			scope: ({ key }: { readonly key: string }): ApiQueryKey => ["admin", "releases", "configs", key, "revisions"],
		}),
		groups: defineQuery(apiContract.featureFlags.groups, { scope: fixedScope("admin", "releases", "groups") }),
		group: defineQuery(apiContract.featureFlags.group, { scope: ({ groupId }: { readonly groupId: string }): ApiQueryKey => ["admin", "releases", "groups", groupId] }),
		groupMembers: defineQuery(apiContract.featureFlags.groupMembers, {
			scope: ({ groupId }: { readonly groupId: string }): ApiQueryKey => ["admin", "releases", "groups", groupId, "members"],
		}),
		experiments: defineQuery(apiContract.featureFlags.experiments, { scope: fixedScope("admin", "releases", "experiments") }),
		experimentMetrics: defineQuery(apiContract.featureFlags.experimentMetrics, { scope: fixedScope("admin", "releases", "experiment-metrics") }),
		experiment: defineQuery(apiContract.featureFlags.experiment, {
			scope: ({ experimentId }: { readonly experimentId: string }): ApiQueryKey => ["admin", "releases", "experiments", experimentId],
		}),
		promotionExport: defineQuery(apiContract.featureFlags.promotionExport, { scope: fixedScope("admin", "releases", "promotion") }),
	},
	/** The signed-in person's account erasure (ADR 077), under `["me"]`: `scopeKey(undefined)` refreshes it after a request or a cancel. */
	privacy: {
		erasure: defineQuery(apiContract.privacy.erasure, { scope: fixedScope("me", "erasure") }),
	},
	/** Customer tiers (ADR 085): the customer's own tier sits with the rest of `["me"]`. */
	tiers: {
		me: defineQuery(apiContract.tiers.me, { scope: fixedScope("me", "tier") }),
		userTier: defineQuery(apiContract.tiers.userTier, { scope: ({ userId }: { readonly userId: string }): ApiQueryKey => ["admin", "users", userId, "tier"] }),
	},
	/** Saved views on admin lists (enhancement 5.10). */
	savedViews: {
		list: defineQuery(apiContract.savedViews.list, { scope: ({ listKey }: { readonly listKey: string }): ApiQueryKey => ["me", "saved-views", listKey] }),
	},
	/** Support erasing an account for someone who asked another way (ADR 077, Q13). */
	adminPrivacy: {
		userErasure: defineQuery(apiContract.adminPrivacy.userErasure, { scope: ({ userId }: { readonly userId: string }): ApiQueryKey => ["admin", "users", userId, "erasure"] }),
	},
	/** A tenant's payments (ADR 020); keyed under `["tenant", slug, "payments"]`. `createPayment` needs an `Idempotency-Key` header. */
	tenantPayments: {
		payments: defineQuery(apiContract.tenantPayments.payments, { scope: tenantScope("payments") }),
		providers: defineQuery(apiContract.tenantPayments.providers, { scope: tenantScope("payments", "providers") }),
		payment: defineQuery(apiContract.tenantPayments.payment, {
			scope: ({ tenantSlug, paymentId }: TenantScope & { readonly paymentId: string }): ApiQueryKey => ["tenant", tenantSlug, "payments", paymentId],
		}),
	},
	files: {
		detail: defineQuery(apiContract.files.detail, { scope: ({ fileId }: { readonly fileId: string }): ApiQueryKey => ["files", "detail", fileId] }),
		downloadUrl: defineQuery(apiContract.files.downloadUrl, { scope: ({ fileId }: { readonly fileId: string }): ApiQueryKey => ["files", "download-url", fileId] }),
	},
	supportAccess: {
		/** Platform admins: every grant, newest first. Invalidate after request / revoke. */
		list: defineQuery(apiContract.supportAccess.list, { scope: fixedScope("support-access", "grants") }),
		/** The tenant owner's grants (to approve). */
		tenantList: defineQuery(apiContract.supportAccess.tenantList, { scope: tenantScope("support-access") }),
	},
	/**
	 * A tenant's own access (ADR 067). Every key sits under `["tenant", slug, "access"]`, so one invalidation of
	 * `roles.scopeKey` / `shares.scopeKey` refreshes the lists after any change.
	 */
	tenantAccess: {
		roles: defineQuery(apiContract.tenantAccess.roles, { scope: tenantScope("access", "roles") }),
		roleHolders: defineQuery(apiContract.tenantAccess.roleHolders, {
			scope: ({ tenantSlug, roleId }: TenantScope & { readonly roleId: string }): ApiQueryKey => ["tenant", tenantSlug, "access", "roles", roleId, "holders"],
		}),
		member: defineQuery(apiContract.tenantAccess.member, {
			scope: ({ tenantSlug, membershipId }: TenantScope & { readonly membershipId: string }): ApiQueryKey => ["tenant", tenantSlug, "access", "members", membershipId],
		}),
		memberGrants: defineQuery(apiContract.tenantAccess.memberGrants, {
			scope: ({ tenantSlug, membershipId }: TenantScope & { readonly membershipId: string }): ApiQueryKey => [
				"tenant",
				tenantSlug,
				"access",
				"members",
				membershipId,
				"grants",
			],
		}),
		shares: defineQuery(apiContract.tenantAccess.shares, { scope: tenantScope("access", "shares") }),
	},
	tenants: {
		/** The member's tenants (membership + capabilities), every page: invalidate `scopeKey(undefined)` after any identity or membership change. */
		membershipsBootstrap: defineQuery(apiContract.tenants.membershipsBootstrap, { scope: fixedScope("tenants", "memberships") }),
		context: defineQuery(apiContract.tenants.context, { scope: tenantScope("context") }),
		listMembers: defineQuery(apiContract.tenants.listMembers, { scope: tenantScope("members", "list") }),
		listMemberInvites: defineQuery(apiContract.tenants.listMemberInvites, { scope: tenantScope("members", "invites") }),
		/** The tenant's active customer bans. Invalidate it and `redemptions` (the log's "banned" badge) after a ban or a lift. */
		customerBans: defineQuery(apiContract.tenants.customerBans, { scope: tenantScope("customer-bans") }),
		/** The tenant's lifecycle state, suspension and appeals — readable while suspended or pending deletion. */
		lifecycle: defineQuery(apiContract.tenants.lifecycle, { scope: tenantScope("lifecycle") }),
		registerAndAcceptTeamInvite: defineMutation(apiContract.tenants.registerAndAcceptTeamInvite, { baseOptions: { headers: clientTypeHeader("merchant") } }),
		kyb: {
			get: defineQuery(apiContract.tenants.kyb.get, { scope: tenantScope("kyb") }),
			downloadDocument: defineQuery(apiContract.tenants.kyb.downloadDocument, { scope: tenantScope("kyb", "documents", "download") }),
		},
		rewards: {
			list: defineQuery(apiContract.tenants.rewards.list, { scope: tenantScope("rewards", "list") }),
			get: defineQuery(apiContract.tenants.rewards.get, { scope: tenantScope("rewards", "detail") }),
			summary: defineQuery(apiContract.tenants.rewards.summary, { scope: tenantScope("rewards", "summary") }),
			/** Who a reward is for: everyone, or its chosen customers (the editor's "Who can claim"). */
			audience: defineQuery(apiContract.tenants.rewards.audience, {
				scope: ({ tenantSlug, rewardId }: TenantScope & { readonly rewardId: string }): ApiQueryKey => ["tenant", tenantSlug, "rewards", "audience", rewardId],
			}),
			/** The tenant's customers to give a reward to (search by name or email; masked emails only). */
			customers: defineQuery(apiContract.tenants.rewards.customers, { scope: tenantScope("rewards", "customers") }),
		},
		apiKeys: { list: defineQuery(apiContract.tenants.apiKeys.list, { scope: tenantScope("api-keys", "list") }) },
		/** Outgoing webhooks (ADR 082): the tenant's endpoints and the delivery log (`merchant:manage_webhooks`), nested under the tenant. */
		webhooks: routerFromContract(apiContract.tenantWebhooks, {
			endpoints: defineQuery(apiContract.tenantWebhooks.endpoints, { scope: tenantScope("webhooks", "endpoints") }),
			endpoint: defineQuery(apiContract.tenantWebhooks.endpoint, {
				scope: ({ tenantSlug, endpointId }: TenantScope & { readonly endpointId: string }): ApiQueryKey => ["tenant", tenantSlug, "webhooks", "endpoint", endpointId],
			}),
			deliveries: defineQuery(apiContract.tenantWebhooks.deliveries, { scope: tenantScope("webhooks", "deliveries") }),
		}),
		terminals: {
			list: defineQuery(apiContract.tenants.terminals.list, { scope: tenantScope("terminals", "list") }),
			summary: defineQuery(apiContract.tenants.terminals.summary, { scope: tenantScope("terminals", "summary") }),
			get: defineQuery(apiContract.tenants.terminals.get, { scope: tenantScope("terminals", "detail") }),
			settings: defineQuery(apiContract.tenants.terminals.settings, { scope: tenantScope("terminals", "settings") }),
		},
		redemptions: defineQuery(apiContract.tenants.redemptions, { scope: tenantScope("redemptions") }),
		analytics: defineQuery(apiContract.tenants.analytics, { scope: tenantScope("analytics") }),
		/** The merchant analytics dashboard (custom range + interval, breakdowns); the export is `apiDownloads.tenants.analyticsExport`. */
		analyticsDashboard: defineQuery(apiContract.tenants.analyticsDashboard, { scope: tenantScope("analytics", "dashboard") }),
	},
	/** The tenant's outgoing webhooks live under `tenants.webhooks` (above), next to the rest of the tenant's own data. */
	tenantWebhooks: omitFromRouter("nested under tenants.webhooks"),
	/** The partner integration API (API-key authentication, server to server): no browser or app session calls it. */
	integration: omitFromRouter("machine API with API-key authentication, never called from an app session"),

	rewardsAdmin: {
		pendingRewards: defineQuery(apiContract.rewardsAdmin.pendingRewards, { scope: fixedScope("rewards-admin", "pending") }),
		/** One reward in full (the moderation detail page); its key prefixes the reward's image downloads. */
		getReward: defineQuery(apiContract.rewardsAdmin.getReward, {
			scope: ({ rewardId }: { readonly rewardId: string }): ApiQueryKey => ["rewards-admin", "rewards", rewardId],
		}),
		listTenants: defineQuery(apiContract.rewardsAdmin.listTenants, { scope: fixedScope("rewards-admin", "tenants") }),
		getTenant: defineQuery(apiContract.rewardsAdmin.getTenant, { scope: ({ tenantId }: AdminTenantScope): ApiQueryKey => ["rewards-admin", "tenant", tenantId] }),
		downloadTenantDocument: defineQuery(apiContract.rewardsAdmin.downloadTenantDocument, {
			scope: ({ tenantId }: AdminTenantScope): ApiQueryKey => ["rewards-admin", "tenant", tenantId, "documents", "download"],
		}),
		getTenantLifecycle: defineQuery(apiContract.rewardsAdmin.getTenantLifecycle, {
			scope: ({ tenantId }: AdminTenantScope): ApiQueryKey => ["rewards-admin", "tenant", tenantId, "lifecycle"],
		}),
		/** Whether this deployment may invite a new merchant (false in single-tenant mode). */
		inviteAvailability: defineQuery(apiContract.rewardsAdmin.inviteAvailability, { scope: fixedScope("rewards-admin", "invites", "availability") }),
		previewInviteEmail: defineQuery(apiContract.rewardsAdmin.previewInviteEmail, { scope: fixedScope("rewards-admin", "invites", "preview-email") }),
		salesAnalytics: defineQuery(apiContract.rewardsAdmin.salesAnalytics, { scope: fixedScope("rewards-admin", "analytics", "sales") }),
		/** The platform analytics dashboard; the export is `apiDownloads.rewardsAdmin.analyticsExport`. */
		analyticsDashboard: defineQuery(apiContract.rewardsAdmin.analyticsDashboard, { scope: fixedScope("rewards-admin", "analytics", "dashboard") }),
		/** A signed URL that downloads one image of a reward — fetched on demand (`fetchOrThrow`), it expires. */
		downloadRewardImage: defineQuery(apiContract.rewardsAdmin.downloadRewardImage, {
			scope: ({ rewardId }: { readonly rewardId: string }): ApiQueryKey => ["rewards-admin", "rewards", rewardId, "images", "download"],
		}),
		listLocationRequests: defineQuery(apiContract.rewardsAdmin.listLocationRequests, { scope: fixedScope("rewards-admin", "location-requests") }),
	},
	sampleCategory: {
		list: defineQuery(apiContract.sampleCategory.list, { scope: fixedScope("sample-category", "list") }),
		detail: defineQuery(apiContract.sampleCategory.detail, { scope: ({ id }: { readonly id: string }): ApiQueryKey => ["sample-category", "detail", id] }),
	},
	kanban: {
		/** One whole board — moves answer it too: set it with `queryClient.setQueryData`. */
		board: defineQuery(apiContract.kanban.board, { scope: ({ board }: KanbanBoardScope): ApiQueryKey => [KANBAN_QUERY_ROOT, "board", board] }),
		/** Everyone an item can be assigned to. */
		people: defineQuery(apiContract.kanban.people, { scope: fixedScope(KANBAN_QUERY_ROOT, "people") }),
		/** Live items of either board for a parent or link picker. */
		items: defineQuery(apiContract.kanban.items, { scope: fixedScope(KANBAN_QUERY_ROOT, "items") }),
		/** Items ranked by key, then title — the command palette and the Move to… picker. */
		search: defineQuery(apiContract.kanban.search, { scope: fixedScope(KANBAN_QUERY_ROOT, "search") }),
		task: defineQuery(apiContract.kanban.task, { scope: ({ taskId }: KanbanTaskScope): ApiQueryKey => [KANBAN_QUERY_ROOT, "task", taskId] }),
		/** One page per cursor, under the task's scope (invalidating the task refreshes its comments). */
		comments: defineQuery(apiContract.kanban.comments, { scope: ({ taskId }: KanbanTaskScope): ApiQueryKey => [KANBAN_QUERY_ROOT, "task", taskId, "comments"] }),
		/** One page of history per cursor, under the item's scope (invalidating the item refreshes it). */
		activity: defineQuery(apiContract.kanban.activity, { scope: ({ taskId }: KanbanTaskScope): ApiQueryKey => [KANBAN_QUERY_ROOT, "task", taskId, "activity"] }),
		/** A short-lived signed link: fetch it on demand (`fetchOrThrow`), never cache it. */
		attachmentDownload: defineQuery(apiContract.kanban.attachmentDownload, {
			scope: ({ taskId, attachmentId }: KanbanAttachmentScope): ApiQueryKey => [KANBAN_QUERY_ROOT, "task", taskId, "attachment", attachmentId],
		}),
	},
	/** The operations console (ADR 068). Every query sits under `["operations", …]`: invalidate the root after a change. */
	operations: {
		overview: defineQuery(apiContract.operations.overview, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "overview") }),
		servers: defineQuery(apiContract.operations.servers, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "servers") }),
		server: defineQuery(apiContract.operations.server, { scope: ({ serverId }: { readonly serverId: string }): ApiQueryKey => [OPERATIONS_QUERY_ROOT, "server", serverId] }),
		serverHistory: defineQuery(apiContract.operations.serverHistory, {
			scope: ({ serverId }: { readonly serverId: string }): ApiQueryKey => [OPERATIONS_QUERY_ROOT, "server", serverId, "history"],
		}),
		instances: defineQuery(apiContract.operations.instances, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "instances") }),
		instanceHistory: defineQuery(apiContract.operations.instanceHistory, {
			scope: ({ instanceId }: { readonly instanceId: string }): ApiQueryKey => [OPERATIONS_QUERY_ROOT, "instance", instanceId, "history"],
		}),
		dependencies: defineQuery(apiContract.operations.dependencies, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "dependencies") }),
		dependencyHistory: defineQuery(apiContract.operations.dependencyHistory, {
			scope: ({ dependency }: { readonly dependency: string }): ApiQueryKey => [OPERATIONS_QUERY_ROOT, "dependency", dependency, "history"],
		}),
		alerts: defineQuery(apiContract.operations.alerts, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "alerts") }),
		alertSettings: defineQuery(apiContract.operations.alertSettings, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "alert-settings") }),
		backups: defineQuery(apiContract.operations.backups, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "backups") }),
		loadTests: defineQuery(apiContract.operations.loadTests, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "load-tests") }),
		loadTest: defineQuery(apiContract.operations.loadTest, { scope: ({ runId }: { readonly runId: string }): ApiQueryKey => [OPERATIONS_QUERY_ROOT, "load-test", runId] }),
		/** Rate limiting (ADR 071): policies, refusals, tenant overrides and penalties. */
		rateLimits: defineQuery(apiContract.operations.rateLimits, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "rate-limits") }),
		rateLimitOverrides: defineQuery(apiContract.operations.rateLimitOverrides, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "rate-limits", "overrides") }),
		/** The distributed cache (ADR 072): per-cache stats, Redis memory, flushes. */
		cache: defineQuery(apiContract.operations.cache, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "cache") }),
		/** Background job queues (enhancement 4.4). */
		queues: defineQuery(apiContract.operations.queues, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "queues") }),
		queueFailedJobs: defineQuery(apiContract.operations.queueFailedJobs, {
			scope: ({ queueName }: { readonly queueName: string }): ApiQueryKey => [OPERATIONS_QUERY_ROOT, "queues", queueName, "failed"],
		}),
		/** The public status page and its incidents (enhancement 4.5). */
		publicStatus: defineQuery(apiContract.operations.publicStatus, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "public-status") }),
		statusIncidents: defineQuery(apiContract.operations.statusIncidents, { scope: fixedScope(OPERATIONS_QUERY_ROOT, "status-incidents") }),
		statusIncident: defineQuery(apiContract.operations.statusIncident, {
			scope: ({ incidentId }: { readonly incidentId: string }): ApiQueryKey => [OPERATIONS_QUERY_ROOT, "status-incident", incidentId],
		}),
		/** The monitoring agent's report (a server's own token, not a session): no app calls it. */
		agentReport: omitFromRouter("the monitoring agent's endpoint, authenticated by the server's own token"),
	},
	product: {
		list: defineQuery(apiContract.product.list, { scope: fixedScope("product", "list") }),
		detail: defineQuery(apiContract.product.detail, { scope: ({ id }: { readonly id: string }): ApiQueryKey => ["product", "detail", id] }),
	},
});

/** The full router tree — used to derive the client router + server caller types. */
export type ApiRouter = typeof apiRouter;
