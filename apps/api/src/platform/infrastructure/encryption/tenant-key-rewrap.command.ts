import { z } from "zod";

import { RequestContextService } from "../context/request-context";
import { getApiConfig } from "../../../config/api-config";
import { TypedConfigService } from "../../../config/typed-config.service";
import { PrismaService } from "../../../prisma/prisma.service";
import { TenantTransactionService } from "../../../prisma/tenant-transaction.service";
import { createTenantAuditPort } from "../../../contexts/tenancy/public-api";
import { createTenantKeyManagement } from "./kms/tenant-key-management.factory";
import { TenantEncryptionKeyRepository } from "./tenant-encryption-key.repository";
import { TenantEncryptionService, type TenantKeyRewrapSummary } from "./tenant-encryption.service";

const ACTOR_FLAG = "--actor-user-id";

/** Exit codes of the re-wrap command. */
export const REWRAP_EXIT_CODES = { success: 0, keysFailed: 1, usage: 64 } satisfies Record<string, number>;

export const TenantKeyRewrapArgsSchema = z.object({ actorUserId: z.uuid({ error: `${ACTOR_FLAG} must be the id (uuid) of an active SuperAdmin` }) });
export type TenantKeyRewrapArgs = z.output<typeof TenantKeyRewrapArgsSchema>;

/** `--actor-user-id <uuid>` (also `--actor-user-id=<uuid>`), validated. */
export function parseTenantKeyRewrapArgs(argv: readonly string[]): z.ZodSafeParseResult<TenantKeyRewrapArgs> {
	const inline: string | undefined = argv.find((arg: string): boolean => arg.startsWith(`${ACTOR_FLAG}=`));
	const flagIndex: number = argv.indexOf(ACTOR_FLAG);
	const actorUserId: string | undefined = inline?.slice(ACTOR_FLAG.length + 1) ?? (flagIndex === -1 ? undefined : argv[flagIndex + 1]);
	return TenantKeyRewrapArgsSchema.safeParse({ actorUserId });
}

/** What the command runs on: the re-wrap use case, and how to release its database connection afterwards. */
export interface TenantKeyRewrapRuntime {
	readonly service: Pick<TenantEncryptionService, "rewrapToCurrentKek">;
	close(): Promise<void>;
}

/**
 * Composes the encryption service by hand (no Nest container — the script runs under tsx without decorator metadata)
 * over its own Prisma client.
 */
export function composeTenantKeyRewrap(config: TypedConfigService): TenantKeyRewrapRuntime {
	const prisma = new PrismaService(config);
	const requestContext = new RequestContextService();
	const tenantTx = new TenantTransactionService(prisma, requestContext);
	return {
		service: new TenantEncryptionService(tenantTx, new TenantEncryptionKeyRepository(), createTenantAuditPort(), requestContext, createTenantKeyManagement(config)),
		close: (): Promise<void> => prisma.$disconnect(),
	};
}

/** The runtime over the process environment's configuration (the command-line entry point's). */
export function composeTenantKeyRewrapFromEnvironment(): TenantKeyRewrapRuntime {
	return composeTenantKeyRewrap(new TypedConfigService(getApiConfig()));
}

/** Human-readable outcome; never prints key material. */
export function formatRewrapSummary(summary: TenantKeyRewrapSummary): string {
	const lines: string[] = [
		`Target KEK: ${summary.targetKmsKeyId}`,
		`Re-wrapped: ${String(summary.rewrapped)}`,
		`Already updated concurrently: ${String(summary.concurrentlyUpdated)}`,
		`Failed: ${String(summary.failures.length)}`,
		...summary.failures.map((failure) => `  - key ${failure.tenantKeyId} (tenant ${failure.tenantId}, ${failure.kmsKeyId}): ${failure.reason}`),
	];
	return lines.join("\n");
}

/**
 * Operational entry point (`pnpm db:rewrap-tenant-keys -- --actor-user-id <uuid>`): re-wraps every data key to the
 * current KEK on the runtime `compose` builds (only once the arguments are valid). Exits non-zero if any key could not
 * be re-wrapped.
 */
export async function runTenantKeyRewrap(argv: readonly string[], log: (line: string) => void, compose: () => TenantKeyRewrapRuntime): Promise<number> {
	const args = parseTenantKeyRewrapArgs(argv);
	if (!args.success) {
		log(`Usage: ${ACTOR_FLAG} <superadmin user id>\n${z.prettifyError(args.error)}`);
		return REWRAP_EXIT_CODES.usage;
	}

	const runtime: TenantKeyRewrapRuntime = compose();
	try {
		const summary: TenantKeyRewrapSummary = await runtime.service.rewrapToCurrentKek(args.data.actorUserId);
		log(formatRewrapSummary(summary));
		return summary.failures.length === 0 ? REWRAP_EXIT_CODES.success : REWRAP_EXIT_CODES.keysFailed;
	} finally {
		await runtime.close();
	}
}
