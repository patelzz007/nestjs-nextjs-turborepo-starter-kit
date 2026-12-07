// ============================================
// infrastructure/persistence/prisma-ops-restore-drill.repository.ts — restore drills (split out by plan item A-12)
// ============================================
// Design patterns:
//   - REPOSITORY: implements `OpsRestoreDrillRepository` (append-only log, enhancement 2.6) on the transaction it is
//     given.
//   - Data Mapper: `toRestoreDrill` maps the row, validating the JSON `failures` column with zod.

import type { OpsRestoreDrill as OpsRestoreDrillRow } from "@prisma/client";
import { z } from "zod";

import type { NewOpsRestoreDrill, OpsRestoreDrillRecord, OpsRestoreDrillRepository } from "../../application/ports/operations-repositories.port";
import { epoch, LIVE, type Db } from "./ops-row-mapping";

const DrillFailuresSchema = z.array(z.string());

function toRestoreDrill(row: OpsRestoreDrillRow): OpsRestoreDrillRecord {
	return {
		id: row.id,
		backupId: row.backupId,
		startedAt: epoch(row.startedAt),
		finishedAt: epoch(row.finishedAt),
		outcome: row.outcome,
		tablesChecked: row.tablesChecked,
		rowsRestored: Number(row.rowsRestored),
		failures: DrillFailuresSchema.parse(row.failures),
		migration: row.migration,
	};
}

/** The restore drills' log (enhancement 2.6): append-only. */
export class PrismaOpsRestoreDrillRepository implements OpsRestoreDrillRepository {
	public constructor(private readonly db: Db) {}

	public async record(drill: NewOpsRestoreDrill): Promise<OpsRestoreDrillRecord> {
		return toRestoreDrill(
			await this.db.opsRestoreDrill.create({
				data: {
					backupId: drill.backupId,
					startedAt: BigInt(drill.startedAt),
					finishedAt: BigInt(drill.finishedAt),
					outcome: drill.outcome,
					tablesChecked: drill.tablesChecked,
					rowsRestored: BigInt(drill.rowsRestored),
					failures: [...drill.failures],
					migration: drill.migration,
				},
			}),
		);
	}

	public async recent(limit: number): Promise<readonly OpsRestoreDrillRecord[]> {
		return (await this.db.opsRestoreDrill.findMany({ where: LIVE, orderBy: { startedAt: "desc" }, take: limit })).map(toRestoreDrill);
	}
}
