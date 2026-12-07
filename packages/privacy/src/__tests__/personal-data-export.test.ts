import { Readable } from "node:stream";

import { defineActorContext, type ActorContext, type Clock } from "@kit/core";
import { epochMs, type JsonValue } from "@kit/core/contracts";
import { PersonalDataExportRegistry } from "@kit/personal-data";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { PersonalDataManifestSchema, type PersonalDataManifest } from "../contracts/personal-data";
import {
	exportPersonalData,
	ZipPersonalDataArchive,
	type PersonalDataArchiveFile,
	type PersonalDataArchivePort,
	type PersonalDataExport,
	type PersonalDataExportAuditPort,
	type PersonalDataExportSubject,
} from "../personal-data-export";

const NOW = Date.UTC(2026, 10, 3, 9, 30);
const REQUEST_META = { requestId: "corr-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null };
const ACTORS = defineActorContext(z.string());

/** The product's request, as far as the audit port is concerned. */
interface FakeRequest {
	readonly id: string;
}
const REQUEST: FakeRequest = { id: "req-1" };

function person(impersonatorUserId: string | null = null): ActorContext {
	return ACTORS.actorContextSchema.parse({
		kind: "user",
		userId: "user-1",
		sessionId: "s-1",
		tenantId: null,
		isSuperAdmin: false,
		accessScope: "tenant",
		impersonatorUserId,
		request: REQUEST_META,
	});
}

/** Records the audit call and what was archived, in order. */
class Recorder implements PersonalDataExportAuditPort<FakeRequest>, PersonalDataArchivePort {
	public readonly steps: string[] = [];
	public summary: JsonValue = null;
	public manifest: PersonalDataManifest | null = null;
	public files: readonly PersonalDataArchiveFile[] = [];
	public request: FakeRequest | null = null;

	public recordExport(request: FakeRequest, summary: JsonValue): Promise<void> {
		this.request = request;
		this.steps.push("audit");
		this.summary = summary;
		return Promise.resolve();
	}

	public archive(manifest: PersonalDataManifest, files: readonly PersonalDataArchiveFile[]): Readable {
		this.steps.push("archive");
		this.manifest = manifest;
		this.files = files;
		return Readable.from([]);
	}
}

function exportFor(recorder: Recorder, actor: ActorContext, failAudit = false): Promise<PersonalDataExport> {
	const registry = new PersonalDataExportRegistry<PersonalDataExportSubject>((section: string): string => section);
	registry.register({ section: "claims", description: "Claims", export: () => Promise.resolve({ records: 2, data: [{ id: "c1" }, { id: "c2" }] }) });
	registry.register({ section: "account", description: "Account", export: ({ userId }) => Promise.resolve({ records: 1, data: { userId } }) });
	const audit: PersonalDataExportAuditPort<FakeRequest> = failAudit ? { recordExport: () => Promise.reject(new Error("audit store down")) } : recorder;
	const clock: Clock = { now: () => epochMs(NOW) };
	return exportPersonalData({ registry, archive: recorder, audit, clock }, actor, REQUEST);
}

describe("exportPersonalData", () => {
	it("assembles every section for the person, audits the summary first, then builds the archive", async () => {
		const recorder = new Recorder();
		const result = await exportFor(recorder, person());

		expect(recorder.steps).toStrictEqual(["audit", "archive"]);
		expect(recorder.request).toBe(REQUEST);
		expect(recorder.summary).toStrictEqual({
			export: "personal-data",
			sections: [
				{ name: "account", records: 1 },
				{ name: "claims", records: 2 },
			],
		});
		expect(PersonalDataManifestSchema.parse(recorder.manifest)).toMatchObject({ formatVersion: 1, userId: "user-1", generatedAt: NOW });
		expect(recorder.files.map((file) => file.file)).toStrictEqual(["account.json", "claims.json"]);
		expect(recorder.files.map((file) => file.data)).toStrictEqual([{ userId: "user-1" }, [{ id: "c1" }, { id: "c2" }]]);
		expect(result).toMatchObject({ fileName: "personal-data-2026-11-03.zip", contentType: "application/zip" });
	});

	it("refuses a session impersonating the person, and anyone who isn't a signed-in person", async () => {
		const recorder = new Recorder();
		await expect(exportFor(recorder, person("support-1"))).rejects.toMatchObject({ code: "FORBIDDEN" });
		const anonymous = ACTORS.actorContextSchema.parse({ kind: "anonymous", tenantId: null, request: REQUEST_META });
		await expect(exportFor(recorder, anonymous)).rejects.toMatchObject({ code: "FORBIDDEN" });
		expect(recorder.steps).toStrictEqual([]);
	});

	it("releases nothing when the audit row can't be written", async () => {
		const recorder = new Recorder();
		await expect(exportFor(recorder, person(), true)).rejects.toThrow("audit store down");
		expect(recorder.steps).toStrictEqual([]);
	});
});

describe("ZipPersonalDataArchive", () => {
	it("writes manifest.json then each section, as readable JSON", async () => {
		const manifest: PersonalDataManifest = {
			formatVersion: 1,
			generatedAt: epochMs(NOW),
			userId: "user-1",
			sections: [{ name: "account", file: "account.json", description: "Account", records: 1 }],
		};
		const chunks: Buffer[] = [];
		for await (const chunk of new ZipPersonalDataArchive().archive(manifest, [{ file: "account.json", data: { email: "alice@example.com" } }])) {
			chunks.push(z.instanceof(Buffer).parse(chunk));
		}
		const files = unzipSync(new Uint8Array(Buffer.concat(chunks)));
		expect(Object.keys(files)).toStrictEqual(["manifest.json", "account.json"]);
		expect(PersonalDataManifestSchema.parse(JSON.parse(Buffer.from(files["manifest.json"] ?? new Uint8Array()).toString("utf8")))).toStrictEqual(manifest);
		expect(JSON.parse(Buffer.from(files["account.json"] ?? new Uint8Array()).toString("utf8"))).toStrictEqual({ email: "alice@example.com" });
	});
});
