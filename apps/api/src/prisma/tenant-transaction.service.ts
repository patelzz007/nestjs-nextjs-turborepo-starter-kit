import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

import { TenantTransactionRunner } from "@kit/database";
import { currentWorkCorrelationId, generateCorrelationId } from "@kit/core/node";
import { RequestContextService } from "../platform/infrastructure/context/request-context";
import { DEFAULT_DATABASE_ROLE, parseSystemOperation, systemOperationDefinition, type DatabaseRole, type SystemOperation } from "./system-operation.registry";
import { RLS_MODEL } from "./rls-context";
import { PrismaService } from "./prisma.service";

/**
 * Every database transaction under row-level security: the kit's {@link TenantTransactionRunner} over this
 * product's Prisma client, request context, operation registry and logger. Repositories receive Prisma's
 * interactive-transaction client as `tx`.
 */
@Injectable()
export class TenantTransactionService extends TenantTransactionRunner<Prisma.TransactionClient, SystemOperation, DatabaseRole> {
	public constructor(
		@Inject(PrismaService) prisma: Pick<PrismaService, "ensureConnected" | "$transaction">,
		@Inject(RequestContextService) requestContext: Pick<RequestContextService, "current" | "correlationId" | "recordSystemOperation">,
	) {
		const logger: Logger = new Logger(TenantTransactionService.name);
		super({
			database: prisma,
			rls: RLS_MODEL,
			catalogue: {
				defaultRole: DEFAULT_DATABASE_ROLE,
				parse: parseSystemOperation,
				roleOf: (operation: SystemOperation): DatabaseRole => systemOperationDefinition(operation).role,
				auditLevelOf: (operation: SystemOperation) => systemOperationDefinition(operation).audit,
			},
			// The current request's id, else the enclosing background work's (one system command); else a fresh one.
			correlationId: (): string => requestContext.correlationId() ?? currentWorkCorrelationId() ?? generateCorrelationId(),
			requestOperations: {
				isRecorded: (operation: SystemOperation): boolean => requestContext.current()?.systemOperations.includes(operation) === true,
				record: (operation: SystemOperation): void => {
					requestContext.recordSystemOperation(operation);
				},
			},
			logger,
		});
	}
}
