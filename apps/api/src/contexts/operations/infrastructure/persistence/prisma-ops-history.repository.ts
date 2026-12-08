// ============================================
// infrastructure/persistence/prisma-ops-history.repository.ts — metric history (split out by plan item A-12)
// ============================================
// Design patterns:
//   - REPOSITORY: implements `OpsHistoryRepository` (server, instance and dependency samples per resolution) on the
//     transaction it is given — it never opens one.
//   - Data Mapper: each sample kind has a `select`, a row → point mapper and (servers) a point → row mapper.

import type { Prisma } from "@prisma/client";
import type { EpochMs, OpsDependency, OpsDependencyPoint, OpsInstancePoint, OpsResolution, OpsServerPoint } from "@workspace/shared";

import type { InstanceIdentity, OpsHistoryRepository } from "../../application/ports/operations-repositories.port";
import { epoch, groupBy, LIVE, nullableWhole, numberOrNull, whole, type Db } from "./ops-row-mapping";

const SERVER_POINT_SELECT = {
	serverId: true,
	bucketStart: true,
	cpuPercentAvg: true,
	cpuPercentMax: true,
	stealPercentAvg: true,
	iowaitPercentAvg: true,
	load1Avg: true,
	memoryUsedBytes: true,
	memoryTotalBytes: true,
	memoryPercentMax: true,
	swapUsedBytes: true,
	diskUsedBytes: true,
	diskTotalBytes: true,
	diskPercentMax: true,
	inodesPercentMax: true,
	diskReadBytesPerSec: true,
	diskWriteBytesPerSec: true,
	netRxBytesPerSec: true,
	netTxBytesPerSec: true,
	tcpConnections: true,
	processCount: true,
} satisfies Prisma.OpsServerSampleSelect;

type ServerPointRow = Prisma.OpsServerSampleGetPayload<{ select: typeof SERVER_POINT_SELECT }>;

function toServerPoint(row: ServerPointRow): OpsServerPoint {
	return {
		bucketStart: epoch(row.bucketStart),
		cpuPercentAvg: row.cpuPercentAvg,
		cpuPercentMax: row.cpuPercentMax,
		stealPercentAvg: row.stealPercentAvg,
		iowaitPercentAvg: row.iowaitPercentAvg,
		load1Avg: row.load1Avg,
		memoryUsedBytes: Number(row.memoryUsedBytes),
		memoryTotalBytes: Number(row.memoryTotalBytes),
		memoryPercentMax: row.memoryPercentMax,
		swapUsedBytes: Number(row.swapUsedBytes),
		diskUsedBytes: Number(row.diskUsedBytes),
		diskTotalBytes: Number(row.diskTotalBytes),
		diskPercentMax: row.diskPercentMax,
		inodesPercentMax: row.inodesPercentMax,
		diskReadBytesPerSec: row.diskReadBytesPerSec,
		diskWriteBytesPerSec: row.diskWriteBytesPerSec,
		netRxBytesPerSec: row.netRxBytesPerSec,
		netTxBytesPerSec: row.netTxBytesPerSec,
		tcpConnections: row.tcpConnections,
		processCount: row.processCount,
	};
}

function serverPointData(point: OpsServerPoint): Omit<Prisma.OpsServerSampleUncheckedCreateInput, "serverId" | "resolution" | "bucketStart"> {
	return {
		cpuPercentAvg: point.cpuPercentAvg,
		cpuPercentMax: point.cpuPercentMax,
		stealPercentAvg: point.stealPercentAvg,
		iowaitPercentAvg: point.iowaitPercentAvg,
		load1Avg: point.load1Avg,
		memoryUsedBytes: whole(point.memoryUsedBytes),
		memoryTotalBytes: whole(point.memoryTotalBytes),
		memoryPercentMax: point.memoryPercentMax,
		swapUsedBytes: whole(point.swapUsedBytes),
		diskUsedBytes: whole(point.diskUsedBytes),
		diskTotalBytes: whole(point.diskTotalBytes),
		diskPercentMax: point.diskPercentMax,
		inodesPercentMax: point.inodesPercentMax,
		diskReadBytesPerSec: point.diskReadBytesPerSec,
		diskWriteBytesPerSec: point.diskWriteBytesPerSec,
		netRxBytesPerSec: point.netRxBytesPerSec,
		netTxBytesPerSec: point.netTxBytesPerSec,
		tcpConnections: point.tcpConnections,
		processCount: point.processCount,
	};
}

const INSTANCE_POINT_SELECT = {
	instanceId: true,
	service: true,
	hostname: true,
	version: true,
	bucketStart: true,
	cpuPercentAvg: true,
	cpuPercentMax: true,
	rssBytes: true,
	heapUsedBytes: true,
	eventLoopLagP99Ms: true,
	gcPauseMs: true,
	requestCount: true,
	serverErrorCount: true,
	clientErrorCount: true,
	latencyP50Ms: true,
	latencyP95Ms: true,
	latencyP99Ms: true,
} satisfies Prisma.OpsInstanceSampleSelect;

type InstancePointRow = Prisma.OpsInstanceSampleGetPayload<{ select: typeof INSTANCE_POINT_SELECT }>;

function toInstancePoint(row: InstancePointRow): OpsInstancePoint {
	return {
		bucketStart: epoch(row.bucketStart),
		cpuPercentAvg: row.cpuPercentAvg,
		cpuPercentMax: row.cpuPercentMax,
		rssBytes: Number(row.rssBytes),
		heapUsedBytes: Number(row.heapUsedBytes),
		eventLoopLagP99Ms: row.eventLoopLagP99Ms,
		gcPauseMs: row.gcPauseMs,
		requestCount: row.requestCount,
		serverErrorCount: row.serverErrorCount,
		clientErrorCount: row.clientErrorCount,
		latencyP50Ms: row.latencyP50Ms,
		latencyP95Ms: row.latencyP95Ms,
		latencyP99Ms: row.latencyP99Ms,
	};
}

const DEPENDENCY_POINT_SELECT = {
	dependency: true,
	bucketStart: true,
	upPercent: true,
	latencyMsAvg: true,
	connectionsUsed: true,
	sizeBytes: true,
	memoryUsedBytes: true,
	backlog: true,
	failed: true,
} satisfies Prisma.OpsDependencySampleSelect;

type DependencyPointRow = Prisma.OpsDependencySampleGetPayload<{ select: typeof DEPENDENCY_POINT_SELECT }>;

function toDependencyPoint(row: DependencyPointRow): OpsDependencyPoint {
	return {
		bucketStart: epoch(row.bucketStart),
		upPercent: row.upPercent,
		latencyMsAvg: row.latencyMsAvg,
		connectionsUsed: row.connectionsUsed,
		sizeBytes: numberOrNull(row.sizeBytes),
		memoryUsedBytes: numberOrNull(row.memoryUsedBytes),
		backlog: row.backlog,
		failed: row.failed,
	};
}

/** Metric history: one upserted point per subject, resolution and bucket; range reads; roll-up reads; retention. */
export class PrismaOpsHistoryRepository implements OpsHistoryRepository {
	public constructor(private readonly db: Db) {}

	public async putServerPoint(serverId: string, resolution: OpsResolution, point: OpsServerPoint): Promise<void> {
		const data = serverPointData(point);
		await this.db.opsServerSample.upsert({
			where: { serverId_resolution_bucketStart: { serverId, resolution, bucketStart: BigInt(point.bucketStart) } },
			create: { serverId, resolution, bucketStart: BigInt(point.bucketStart), ...data },
			update: data,
		});
	}

	public async putInstancePoint(instance: InstanceIdentity, resolution: OpsResolution, point: OpsInstancePoint): Promise<void> {
		const data = {
			service: instance.service,
			hostname: instance.hostname,
			version: instance.version,
			cpuPercentAvg: point.cpuPercentAvg,
			cpuPercentMax: point.cpuPercentMax,
			rssBytes: whole(point.rssBytes),
			heapUsedBytes: whole(point.heapUsedBytes),
			eventLoopLagP99Ms: point.eventLoopLagP99Ms,
			gcPauseMs: point.gcPauseMs,
			requestCount: point.requestCount,
			serverErrorCount: point.serverErrorCount,
			clientErrorCount: point.clientErrorCount,
			latencyP50Ms: point.latencyP50Ms,
			latencyP95Ms: point.latencyP95Ms,
			latencyP99Ms: point.latencyP99Ms,
		};
		await this.db.opsInstanceSample.upsert({
			where: { instanceId_resolution_bucketStart: { instanceId: instance.instanceId, resolution, bucketStart: BigInt(point.bucketStart) } },
			create: { instanceId: instance.instanceId, resolution, bucketStart: BigInt(point.bucketStart), ...data },
			update: data,
		});
	}

	public async putDependencyPoint(dependency: OpsDependency, resolution: OpsResolution, point: OpsDependencyPoint): Promise<void> {
		const data = {
			upPercent: point.upPercent,
			latencyMsAvg: point.latencyMsAvg,
			connectionsUsed: point.connectionsUsed,
			sizeBytes: nullableWhole(point.sizeBytes),
			memoryUsedBytes: nullableWhole(point.memoryUsedBytes),
			backlog: point.backlog,
			failed: point.failed,
		};
		await this.db.opsDependencySample.upsert({
			where: { dependency_resolution_bucketStart: { dependency, resolution, bucketStart: BigInt(point.bucketStart) } },
			create: { dependency, resolution, bucketStart: BigInt(point.bucketStart), ...data },
			update: data,
		});
	}

	public async serverPoints(serverId: string, resolution: OpsResolution, from: EpochMs, to: EpochMs): Promise<readonly OpsServerPoint[]> {
		const rows = await this.db.opsServerSample.findMany({
			where: { serverId, resolution, bucketStart: { gte: BigInt(from), lte: BigInt(to) }, ...LIVE },
			select: SERVER_POINT_SELECT,
			orderBy: { bucketStart: "asc" },
		});
		return rows.map(toServerPoint);
	}

	public async instancePoints(instanceId: string, resolution: OpsResolution, from: EpochMs, to: EpochMs): Promise<readonly OpsInstancePoint[]> {
		const rows = await this.db.opsInstanceSample.findMany({
			where: { instanceId, resolution, bucketStart: { gte: BigInt(from), lte: BigInt(to) }, ...LIVE },
			select: INSTANCE_POINT_SELECT,
			orderBy: { bucketStart: "asc" },
		});
		return rows.map(toInstancePoint);
	}

	public async dependencyPoints(dependency: OpsDependency, resolution: OpsResolution, from: EpochMs, to: EpochMs): Promise<readonly OpsDependencyPoint[]> {
		const rows = await this.db.opsDependencySample.findMany({
			where: { dependency, resolution, bucketStart: { gte: BigInt(from), lte: BigInt(to) }, ...LIVE },
			select: DEPENDENCY_POINT_SELECT,
			orderBy: { bucketStart: "asc" },
		});
		return rows.map(toDependencyPoint);
	}

	public async serverMinutePointsBetween(from: EpochMs, to: EpochMs): Promise<ReadonlyMap<string, readonly OpsServerPoint[]>> {
		const rows = await this.db.opsServerSample.findMany({
			where: { resolution: "MINUTE", bucketStart: { gte: BigInt(from), lt: BigInt(to) }, ...LIVE },
			select: SERVER_POINT_SELECT,
			orderBy: { bucketStart: "asc" },
		});
		const grouped = groupBy(rows, (row) => row.serverId);
		return new Map([...grouped].map(([serverId, group]): [string, OpsServerPoint[]] => [serverId, group.map(toServerPoint)]));
	}

	public async instanceMinutePointsBetween(
		from: EpochMs,
		to: EpochMs,
	): Promise<ReadonlyMap<string, { readonly identity: InstanceIdentity; readonly points: readonly OpsInstancePoint[] }>> {
		const rows = await this.db.opsInstanceSample.findMany({
			where: { resolution: "MINUTE", bucketStart: { gte: BigInt(from), lt: BigInt(to) }, ...LIVE },
			select: INSTANCE_POINT_SELECT,
			orderBy: { bucketStart: "asc" },
		});
		// Oldest first: each instance ends up named by its latest row (a restart can change its version). Each series
		// is appended to in place, one linear pass, instead of being copied on every row.
		const instances = new Map<string, { identity: InstanceIdentity; readonly points: OpsInstancePoint[] }>();
		for (const row of rows) {
			const identity: InstanceIdentity = { instanceId: row.instanceId, service: row.service, hostname: row.hostname, version: row.version };
			const known = instances.get(row.instanceId);
			if (known === undefined) {
				instances.set(row.instanceId, { identity, points: [toInstancePoint(row)] });
			} else {
				known.identity = identity;
				known.points.push(toInstancePoint(row));
			}
		}
		return instances;
	}

	public async dependencyMinutePointsBetween(from: EpochMs, to: EpochMs): Promise<ReadonlyMap<OpsDependency, readonly OpsDependencyPoint[]>> {
		const rows = await this.db.opsDependencySample.findMany({
			where: { resolution: "MINUTE", bucketStart: { gte: BigInt(from), lt: BigInt(to) }, ...LIVE },
			select: DEPENDENCY_POINT_SELECT,
			orderBy: { bucketStart: "asc" },
		});
		const grouped = groupBy(rows, (row) => row.dependency);
		return new Map([...grouped].map(([dependency, group]): [OpsDependency, OpsDependencyPoint[]] => [dependency, group.map(toDependencyPoint)]));
	}

	public async recentServerCpu(serverId: string, minutes: number): Promise<readonly number[]> {
		const rows = await this.db.opsServerSample.findMany({
			where: { serverId, resolution: "MINUTE", ...LIVE },
			select: { cpuPercentAvg: true },
			orderBy: { bucketStart: "desc" },
			take: minutes,
		});
		return rows.map((row) => row.cpuPercentAvg);
	}

	/**
	 * Metric history is telemetry, not a business record: past its retention it is removed for good
	 * (ADR 068), like the other retention jobs (outbox, idempotency), never soft-deleted forever.
	 */
	public async prune(resolution: OpsResolution, before: EpochMs): Promise<number> {
		const where = { resolution, bucketStart: { lt: BigInt(before) } };
		const [servers, instances, dependencies] = await Promise.all([
			this.db.opsServerSample.deleteMany({ where }),
			this.db.opsInstanceSample.deleteMany({ where }),
			this.db.opsDependencySample.deleteMany({ where }),
		]);
		return servers.count + instances.count + dependencies.count;
	}
}
