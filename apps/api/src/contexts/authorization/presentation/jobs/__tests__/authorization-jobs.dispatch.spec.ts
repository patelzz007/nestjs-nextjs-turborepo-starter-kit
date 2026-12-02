import { Logger } from "@nestjs/common";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { describeRoutes, mountWithRecorder, sent, type DispatchCase, type Mounted } from "../../../../../../e2e/support/controller-harness";
import { ExpireSupportAccessGrantsCommand } from "../../../application/commands/expire-support-access-grants/expire-support-access-grants.command";
import { ExpireTimeBoundPermissionOverridesCommand } from "../../../application/commands/expire-time-bound-permission-overrides/expire-time-bound-permission-overrides.command";
import { PurgeOldPermissionAuditLogsCommand } from "../../../application/commands/purge-old-permission-audit-logs/purge-old-permission-audit-logs.command";
import { SyncCapabilityCatalogCommand } from "../../../application/commands/sync-capability-catalog/sync-capability-catalog.command";
import { SyncPermissionRegistryCommand } from "../../../application/commands/sync-permission-registry/sync-permission-registry.command";
import {
	AUDIT_LOG_RETENTION_OPERATION,
	CAPABILITY_CATALOG_SYNC_OPERATION,
	PERMISSION_EXPIRY_OPERATION,
	PERMISSION_REGISTRY_SYNC_OPERATION,
	SUPPORT_ACCESS_EXPIRY_OPERATION,
} from "../../../application/ports/authorization.tokens";
import { authorizationSystemActor } from "../../../application/services/rbac-actor";
import { AuditLogRetentionCron } from "../audit-log-retention.cron";
import { AuthorizationCatalogSyncBootstrap } from "../authorization-catalog-sync.bootstrap";
import { PermissionExpiryCron } from "../permission-expiry.cron";
import { SupportAccessExpiryCron } from "../support-access-expiry.cron";

/** Rows one run handled: a busy run logs, an idle one (0) stays quiet. */
const HANDLED = 3;

const auditRetention = sent(PurgeOldPermissionAuditLogsCommand, {
	actor: authorizationSystemActor(AUDIT_LOG_RETENTION_OPERATION, "cron", "Soft-delete permission audit rows past retention"),
});
const overrideExpiry = sent(ExpireTimeBoundPermissionOverridesCommand, {
	actor: authorizationSystemActor(PERMISSION_EXPIRY_OPERATION, "cron", "Expire time-bound direct permission overrides"),
});
const grantExpiry = sent(ExpireSupportAccessGrantsCommand, {
	actor: authorizationSystemActor(SUPPORT_ACCESS_EXPIRY_OPERATION, "cron", "Expire support access grants past their expiry"),
});

describeRoutes(
	AuditLogRetentionCron,
	"provider",
	[HANDLED, 0].map((handled: number): DispatchCase<AuditLogRetentionCron> => ({
		handler: "purgeOldAuditLogs",
		args: [],
		calls: "dispatch",
		with: [auditRetention, { kind: "cron", name: "permission-audit-log-retention" }],
		answer: handled,
		replies: undefined,
	})),
);

describeRoutes(
	PermissionExpiryCron,
	"provider",
	[HANDLED, 0].map((handled: number): DispatchCase<PermissionExpiryCron> => ({
		handler: "expireOverrides",
		args: [],
		calls: "dispatch",
		with: [overrideExpiry, { kind: "cron", name: "permission-expiry" }],
		answer: handled,
		replies: undefined,
	})),
);

describeRoutes(
	SupportAccessExpiryCron,
	"provider",
	[HANDLED, 0].map((handled: number): DispatchCase<SupportAccessExpiryCron> => ({
		handler: "expireGrants",
		args: [],
		calls: "dispatch",
		with: [grantExpiry, { kind: "cron", name: "support-access-expiry" }],
		answer: { expired: handled },
		replies: undefined,
	})),
);

describe("AuthorizationCatalogSyncBootstrap", () => {
	let mounted: Mounted<AuthorizationCatalogSyncBootstrap>;

	beforeAll(async () => {
		mounted = await mountWithRecorder(AuthorizationCatalogSyncBootstrap, "provider");
	});

	afterAll(async () => {
		await mounted.close();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([
		["new permissions", { created: ["REPORT:READ"], updated: [], orphaned: [] }, true, false],
		["changed permissions", { created: [], updated: ["REPORT:READ"], orphaned: ["LEGACY:READ"] }, true, true],
		["nothing to change", { created: [], updated: [], orphaned: [] }, false, false],
	])("syncs the permission registry, then the capability catalog, at boot (%s)", async (_case, result, logsChanges: boolean, logsOrphans: boolean) => {
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		const debug = vi.spyOn(Logger.prototype, "debug").mockImplementation((): void => undefined);
		mounted.recorder.reset();
		mounted.recorder.answer("dispatch", result);

		await mounted.instance.onApplicationBootstrap();

		expect(mounted.recorder.callsTo("dispatch")).toEqual([
			[
				sent(SyncPermissionRegistryCommand, {
					actor: authorizationSystemActor(PERMISSION_REGISTRY_SYNC_OPERATION, "bootstrap", "Push the code permission registry into the permission catalog at boot"),
				}),
				{ kind: "bootstrap", name: "permission-registry-sync" },
			],
			[
				sent(SyncCapabilityCatalogCommand, {
					actor: authorizationSystemActor(CAPABILITY_CATALOG_SYNC_OPERATION, "bootstrap", "Converge platform capability definitions to the permission catalog at boot"),
				}),
				{ kind: "bootstrap", name: "capability-catalog-sync" },
			],
		]);
		expect(log.mock.calls.some(([line]) => String(line).startsWith("Permission registry sync:"))).toBe(logsChanges);
		expect(debug.mock.calls.length > 0).toBe(logsOrphans);
	});
});
