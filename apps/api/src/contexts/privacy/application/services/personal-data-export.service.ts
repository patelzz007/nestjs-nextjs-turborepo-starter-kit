import { Inject, Injectable } from "@nestjs/common";
import type { FastifyRequest } from "fastify";

import { CLOCK, type Clock } from "@kit/core";
import { exportPersonalData, type PersonalDataExport } from "@kit/privacy";
import type { ActorContext } from "../../../../platform/application/actor-context";
import { PersonalDataExportRegistry } from "../../../../platform/application/personal-data/personal-data-export.registry";
import { PERSONAL_DATA_ARCHIVE, PERSONAL_DATA_EXPORT_AUDIT, type PersonalDataArchivePort, type PersonalDataExportAuditPort } from "../ports/personal-data-export.ports";

export type { PersonalDataExport } from "@kit/privacy";

/**
 * "Download my data" (ADR 077): `@kit/privacy`'s assembly over this product's export registry, ZIP archive and audit row.
 *
 * What: collects every section the contexts registered for the signed-in person, packs them into one ZIP and audits
 * the download.
 * How to use: `const download = await this.exports.exportFor(actor, request)`, then stream `download.body`.
 * Where to use: `PersonalDataController` (the route checks the rate limit and refuses impersonation first).
 * Principles: single responsibility (one use case); dependency inversion (the archive and the audit row are ports,
 * so the ZIP library and the audit trail are adapters); it replaces a query + query handler pair that only forwarded
 * to `exportPersonalData` (architecture simplification, step 6).
 */
@Injectable()
export class PersonalDataExportService {
	/**
	 * @param registry - Every context's personal-data sections.
	 * @param archive - Packs the sections into the download.
	 * @param audit - Records that the person downloaded their data.
	 * @param clock - Dates the export.
	 */
	public constructor(
		private readonly registry: PersonalDataExportRegistry,
		@Inject(PERSONAL_DATA_ARCHIVE) private readonly archive: PersonalDataArchivePort,
		@Inject(PERSONAL_DATA_EXPORT_AUDIT) private readonly audit: PersonalDataExportAuditPort,
		@Inject(CLOCK) private readonly clock: Clock,
	) {}

	/**
	 * The signed-in person's data as one ZIP.
	 *
	 * @param actor - The person asking.
	 * @param request - The HTTP request (audited with the download).
	 * @returns The file name, content type and body to send.
	 */
	public exportFor(actor: ActorContext, request: FastifyRequest): Promise<PersonalDataExport> {
		return exportPersonalData({ registry: this.registry, archive: this.archive, audit: this.audit, clock: this.clock }, actor, request);
	}
}
