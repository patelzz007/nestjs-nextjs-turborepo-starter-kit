import type { StoredFile } from "@prisma/client";

import type { SystemOperationRunner } from "../../../../prisma/system-operation-runner";
import { FILES_SCAN_VERDICT_OPERATION } from "../../application/ports/files.tokens";
import type { StoredFileRowReader } from "../adapters/file-processing.adapter";

/** The processing pipeline's row reads: a live file awaiting its verdict, read under the scan-verdict system operation. */
export class SystemOperationStoredFileRows implements StoredFileRowReader {
	public constructor(private readonly transactions: SystemOperationRunner) {}

	public findLive(fileId: string): Promise<StoredFile | null> {
		return this.transactions.withSystemOperation(
			{ operation: FILES_SCAN_VERDICT_OPERATION, reason: "Load a file awaiting its scan verdict", actorUserId: null },
			(tx): Promise<StoredFile | null> => tx.storedFile.findFirst({ where: { id: fileId, isDeleted: false } }),
		);
	}
}
