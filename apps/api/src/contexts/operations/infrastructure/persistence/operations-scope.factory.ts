// ============================================
// infrastructure/persistence/operations-scope.factory.ts — the repositories of one transaction
// ============================================
// Design patterns:
//   - FACTORY: builds every repository of `OperationsScope` on the unit of work's transaction (never
//     cached), plus the transactional email port, so an alert email commits with its alert row.

import type { Prisma } from "@prisma/client";

import type { ScopeFactory, TransactionalEventCollector } from "@kit/core";
import type { NotificationsTransactionalPortsFactory } from "../../../notifications/public-api";
import type { OperationsReadScope, OperationsScope } from "../../application/operations-scope";
import { createPrismaLoadTestTenant } from "../load-test/prisma-load-test-tenant";
import { PrismaLoadTestRepository } from "./prisma-load-test.repository";
import { PrismaOpsAlertRecipientsReader, PrismaOpsAlertRepository } from "./prisma-ops-alert.repository";
import { PrismaOpsBackupRepository } from "./prisma-ops-backup.repository";
import { PrismaOpsHistoryRepository } from "./prisma-ops-history.repository";
import { PrismaOpsRestoreDrillRepository } from "./prisma-ops-restore-drill.repository";
import { PrismaOpsServerRepository } from "./prisma-ops-server.repository";
import { PrismaOpsSettingsRepository } from "./prisma-ops-settings.repository";
import { PrismaStatusIncidentRepository } from "./prisma-status-incident.repository";

/** The read-only repositories on one transaction. */
export function createOperationsReadScope(db: Prisma.TransactionClient): OperationsReadScope {
	return {
		servers: new PrismaOpsServerRepository(db),
		history: new PrismaOpsHistoryRepository(db),
		alerts: new PrismaOpsAlertRepository(db),
		settings: new PrismaOpsSettingsRepository(db),
		recipients: new PrismaOpsAlertRecipientsReader(db),
		backups: new PrismaOpsBackupRepository(db),
		restoreDrills: new PrismaOpsRestoreDrillRepository(db),
		statusIncidents: new PrismaStatusIncidentRepository(db, "staff"),
		loadTests: new PrismaLoadTestRepository(db),
		loadTestTenant: createPrismaLoadTestTenant(db),
	};
}

export class OperationsScopeFactory implements ScopeFactory<OperationsScope, Prisma.TransactionClient> {
	public constructor(private readonly notifications: Pick<NotificationsTransactionalPortsFactory, "create">) {}

	public create(db: Prisma.TransactionClient, events: TransactionalEventCollector): OperationsScope {
		const loadTestTenant = createPrismaLoadTestTenant(db);
		const notifications = this.notifications.create(db, events);
		return {
			...createOperationsReadScope(db),
			loadTestTenant,
			purge: loadTestTenant,
			emails: notifications.emailRequests,
			notifications: notifications.notifications,
		};
	}
}
