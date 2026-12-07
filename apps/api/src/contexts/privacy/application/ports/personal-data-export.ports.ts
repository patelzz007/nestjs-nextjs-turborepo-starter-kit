import type { PersonalDataExportAuditPort as KitPersonalDataExportAuditPort } from "@kit/privacy";
import type { FastifyRequest } from "fastify";

// The export ports are @kit/privacy's; the audit row is this product's request's sensitive-read row (ADR 025).
export type { PersonalDataArchiveFile, PersonalDataArchivePort } from "@kit/privacy";

/** Records the export as the request's sensitive-read audit row, BEFORE anything leaves the server. */
export type PersonalDataExportAuditPort = KitPersonalDataExportAuditPort<FastifyRequest>;

export const PERSONAL_DATA_ARCHIVE = Symbol("PERSONAL_DATA_ARCHIVE");
export const PERSONAL_DATA_EXPORT_AUDIT = Symbol("PERSONAL_DATA_EXPORT_AUDIT");
