import { Inject } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { exportPersonalData, type PersonalDataExport } from "@kit/privacy";

import { CLOCK, type Clock } from "@kit/core";
import { PersonalDataExportRegistry } from "../../../../../platform/application/personal-data/personal-data-export.registry";
import { PERSONAL_DATA_ARCHIVE, PERSONAL_DATA_EXPORT_AUDIT, type PersonalDataArchivePort, type PersonalDataExportAuditPort } from "../../ports/personal-data-export.ports";
import { ExportPersonalDataQuery } from "./export-personal-data.query";

export type { PersonalDataExport } from "@kit/privacy";

/** "Download my data" (ADR 077): @kit/privacy's assembly over this product's registry, archive and audit row. */
@QueryHandler(ExportPersonalDataQuery)
export class ExportPersonalDataHandler implements IQueryHandler<ExportPersonalDataQuery, PersonalDataExport> {
	public constructor(
		private readonly registry: PersonalDataExportRegistry,
		@Inject(PERSONAL_DATA_ARCHIVE) private readonly archive: PersonalDataArchivePort,
		@Inject(PERSONAL_DATA_EXPORT_AUDIT) private readonly audit: PersonalDataExportAuditPort,
		@Inject(CLOCK) private readonly clock: Clock,
	) {}

	public execute({ actor, request }: ExportPersonalDataQuery): Promise<PersonalDataExport> {
		return exportPersonalData({ registry: this.registry, archive: this.archive, audit: this.audit, clock: this.clock }, actor, request);
	}
}
