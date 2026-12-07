// ============================================
// infrastructure/persistence/prisma-ops-server.repository.ts — monitored servers (split out by plan item A-12)
// ============================================
// Design patterns:
//   - REPOSITORY: implements `OpsServerRepository` on the transaction it is given — it never opens one (DIP: the
//     application depends on the port, not on Prisma).
//   - Data Mapper: `toServer` maps the row (BigInt epochs and byte counts) to the contract shape.

import type { OpsServer as OpsServerRow } from "@prisma/client";
import type { EpochMs, OpsHostFacts, OpsServerProvider } from "@workspace/shared";

import type { OpsServerRecord, OpsServerRepository } from "../../application/ports/operations-repositories.port";
import { epoch, epochOrNull, LIVE, numberOrNull, whole, type Db } from "./ops-row-mapping";

function toServer(row: OpsServerRow): OpsServerRecord {
	return {
		id: row.id,
		name: row.name,
		provider: row.provider,
		providerServerId: row.providerServerId,
		agentTokenPrefix: row.agentTokenPrefix,
		lastSeenAt: epochOrNull(row.lastSeenAt),
		agentVersion: row.agentVersion,
		hostname: row.hostname,
		os: row.os,
		kernel: row.kernel,
		cpuModel: row.cpuModel,
		cpuCores: row.cpuCores,
		memoryTotalBytes: numberOrNull(row.memoryTotalBytes),
		uptimeSeconds: numberOrNull(row.uptimeSeconds),
		createdAt: epoch(row.createdAt),
	};
}

/** The servers whose agents report to the console: registration, token rotation, revocation and each report's facts. */
export class PrismaOpsServerRepository implements OpsServerRepository {
	public constructor(private readonly db: Db) {}

	public async list(): Promise<readonly OpsServerRecord[]> {
		return (await this.db.opsServer.findMany({ where: LIVE, orderBy: { name: "asc" } })).map(toServer);
	}

	public async find(serverId: string): Promise<OpsServerRecord | null> {
		const row = await this.db.opsServer.findFirst({ where: { id: serverId, ...LIVE } });
		return row === null ? null : toServer(row);
	}

	public async findByTokenHash(tokenHash: string): Promise<OpsServerRecord | null> {
		const row = await this.db.opsServer.findFirst({ where: { agentTokenHash: tokenHash, ...LIVE } });
		return row === null ? null : toServer(row);
	}

	public async isNameTaken(name: string): Promise<boolean> {
		return (await this.db.opsServer.count({ where: { name: { equals: name, mode: "insensitive" }, ...LIVE } })) > 0;
	}

	public async create(server: {
		readonly name: string;
		readonly provider: OpsServerProvider;
		readonly providerServerId: string | null;
		readonly tokenHash: string;
		readonly tokenPrefix: string;
	}): Promise<OpsServerRecord> {
		return toServer(
			await this.db.opsServer.create({
				data: {
					name: server.name,
					provider: server.provider,
					providerServerId: server.providerServerId,
					agentTokenHash: server.tokenHash,
					agentTokenPrefix: server.tokenPrefix,
				},
			}),
		);
	}

	public async replaceToken(serverId: string, token: { readonly tokenHash: string; readonly tokenPrefix: string }): Promise<OpsServerRecord> {
		return toServer(await this.db.opsServer.update({ where: { id: serverId }, data: { agentTokenHash: token.tokenHash, agentTokenPrefix: token.tokenPrefix } }));
	}

	public async revoke(serverId: string, now: EpochMs, actorUserId: string): Promise<void> {
		await this.db.opsServer.update({ where: { id: serverId }, data: { isDeleted: true, deletedAt: BigInt(now), deletedBy: actorUserId } });
	}

	public async recordReport(serverId: string, report: { readonly agentVersion: string; readonly host: OpsHostFacts; readonly at: EpochMs }): Promise<void> {
		await this.db.opsServer.update({
			where: { id: serverId },
			data: {
				lastSeenAt: BigInt(report.at),
				agentVersion: report.agentVersion,
				hostname: report.host.hostname,
				os: report.host.os,
				kernel: report.host.kernel,
				cpuModel: report.host.cpuModel,
				cpuCores: report.host.cpuCores,
				memoryTotalBytes: whole(report.host.memoryTotalBytes),
				uptimeSeconds: whole(report.host.uptimeSeconds),
			},
		});
	}
}
