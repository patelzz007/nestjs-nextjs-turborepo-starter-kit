import { Readable } from "node:stream";

import { epochMs, type EpochMs, type JsonValue, type PersonalDataManifest } from "@workspace/shared";
import type { FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";

import { captureFastifyRequest } from "../../../../e2e/support/fastify-request";
import { ActorContextSchema, systemActor, type ActorContext } from "../../../platform/application/actor-context";
import {
	ACCOUNT_ERASE_OPERATION,
	ACCOUNT_ERASURE_REQUEST_OPERATION,
	PersonalDataErasureRegistry,
} from "../../../platform/application/personal-data/personal-data-erasure.registry";
import { PersonalDataExportRegistry } from "../../../platform/application/personal-data/personal-data-export.registry";
import { CompleteDueErasuresCommand } from "../application/commands/complete-due-erasures/complete-due-erasures.command";
import { CompleteDueErasuresHandler } from "../application/commands/complete-due-erasures/complete-due-erasures.handler";
import type { AccountErasureRecord, AccountErasureStore } from "../application/ports/account-erasure.store";
import type { PersonalDataArchiveFile, PersonalDataArchivePort, PersonalDataExportAuditPort } from "../application/ports/personal-data-export.ports";
import { ExportPersonalDataHandler } from "../application/queries/export-personal-data/export-personal-data.handler";
import { ExportPersonalDataQuery } from "../application/queries/export-personal-data/export-personal-data.query";
import { AccountErasureService } from "../application/services/account-erasure.service";

const NOW = Date.UTC(2026, 10, 3, 10, 0);
const CRON = systemActor(ACCOUNT_ERASE_OPERATION, "cron", null, "test", null);
const DUE: AccountErasureRecord = {
	id: "e-1",
	userId: "alice",
	status: "PENDING",
	requestedByUserId: "alice",
	reason: null,
	requestedAt: NOW,
	scheduledFor: NOW,
	cancelledAt: null,
	cancelledByUserId: null,
	completedAt: null,
};

function rejectingStore(): AccountErasureStore {
	const missing = (): Promise<AccountErasureRecord> => Promise.reject(new Error("not used"));
	return {
		latestOwn: missing,
		latestOf: missing,
		findOpen: missing,
		create: missing,
		cancel: missing,
		due: (): Promise<readonly AccountErasureRecord[]> => Promise.resolve([DUE]),
		maskInKeptRecords: (): Promise<number> => Promise.reject(new Error("not used")),
		complete: missing,
	};
}

const CLOCK = { now: (): EpochMs => epochMs(NOW) };

describe("the privacy bindings to @kit/privacy", () => {
	it("names the erasure operations from the kit, inside this product's catalogue", () => {
		expect([ACCOUNT_ERASURE_REQUEST_OPERATION, ACCOUNT_ERASE_OPERATION]).toStrictEqual(["privacy.account.erasure.request", "privacy.account.erase"]);
	});

	it("runs due erasures through the command handler; a failure is counted (and logged by Nest), never thrown", async () => {
		const registry = new PersonalDataErasureRegistry();
		const service = new AccountErasureService({ store: rejectingStore(), registry, clock: CLOCK, ids: { next: (): string => "id" } });

		await expect(new CompleteDueErasuresHandler(service).execute(new CompleteDueErasuresCommand(CRON))).resolves.toStrictEqual({ completed: 0, failed: 1, blocked: 0 });
	});

	it("assembles the export through the kit, auditing the request it was given", async () => {
		const audited: FastifyRequest[] = [];
		const audit: PersonalDataExportAuditPort = {
			recordExport: (request: FastifyRequest, _summary: JsonValue): Promise<void> => {
				audited.push(request);
				return Promise.resolve();
			},
		};
		const archive: PersonalDataArchivePort = { archive: (_manifest: PersonalDataManifest, _files: readonly PersonalDataArchiveFile[]): Readable => Readable.from([]) };
		const person: ActorContext = ActorContextSchema.parse({
			kind: "user",
			userId: "alice",
			sessionId: "s-1",
			tenantId: null,
			isSuperAdmin: false,
			accessScope: "tenant",
			impersonatorUserId: null,
			request: { requestId: "corr-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
		});
		const request = await captureFastifyRequest({ headers: {} });

		const result = await new ExportPersonalDataHandler(new PersonalDataExportRegistry(), archive, audit, CLOCK).execute(new ExportPersonalDataQuery(person, request));

		expect(result).toMatchObject({ fileName: "personal-data-2026-11-03.zip", contentType: "application/zip" });
		expect(audited).toStrictEqual([request]);
	});
});
