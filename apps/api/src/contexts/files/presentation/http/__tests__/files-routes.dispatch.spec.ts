import { describe, expect, it } from "vitest";

import { callHandler, describeRoutes, mountWithRecorder, sent } from "../../../../../../e2e/support/controller-harness";
import { RecordingReply } from "../../../../../../e2e/support/fake-reply";
import { testRequest } from "../../../../../../e2e/support/http-execution-context";
import { ApplyFileProcessingResultCommand } from "../../../application/commands/apply-file-processing-result/apply-file-processing-result.command";
import { DeleteFileCommand } from "../../../application/commands/delete-file/delete-file.command";
import { LOCAL_PUBLIC_ASSET_CACHE_CONTROL } from "../../../application/ports/local-storage-transfer.port";
import { FilesController } from "../files.controller";
import { LocalStorageTransferController } from "../local-storage-transfer.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "anonymous", tenantId: null };
const FILE_ID = "0199d0c0-0000-7000-8000-0000000000f1";
const RESULT = { fileId: FILE_ID, verdict: "CLEAN" };
const ACK = { success: true };

describeRoutes(FilesController, "controller", [
	{
		handler: "processingCallback",
		args: [ACTOR, "callback-secret", RESULT],
		calls: "execute",
		with: [sent(ApplyFileProcessingResultCommand, { actor: ACTOR, callbackSecret: "callback-secret", input: RESULT })],
		replies: ACK,
	},
	{
		handler: "processingCallback",
		args: [ACTOR, undefined, RESULT],
		calls: "execute",
		with: [sent(ApplyFileProcessingResultCommand, { actor: ACTOR, callbackSecret: null, input: RESULT })],
		replies: ACK,
	},
	{ handler: "deleteFile", args: [ACTOR, { fileId: FILE_ID }], calls: "execute", with: [sent(DeleteFileCommand, { actor: ACTOR, fileId: FILE_ID })], replies: ACK },
]);

const REQUEST = testRequest();

describeRoutes(LocalStorageTransferController, "controller", [
	{ handler: "localUpload", args: [{ fileId: FILE_ID }, REQUEST], calls: "upload", with: [FILE_ID, REQUEST], replies: ACK },
]);

describe("LocalStorageTransferController.localPublicVariant", () => {
	it("serves a public rendition, cached like the public file itself", async () => {
		const mounted = await mountWithRecorder(LocalStorageTransferController, "controller");
		const reply = new RecordingReply();
		const stream = { kind: "object-stream" };
		mounted.recorder.answer("downloadPublicVariant", { mimeType: "image/webp", fileName: "avatar (thumb).webp", disposition: "inline", stream });

		await callHandler(mounted.instance, "localPublicVariant", [{ fileId: FILE_ID, variant: "thumbnail" }, reply]);

		expect(mounted.recorder.calls).toEqual([{ method: "downloadPublicVariant", args: [FILE_ID, "thumbnail"] }]);
		expect(reply.headers.get("Cache-Control")).toBe(LOCAL_PUBLIC_ASSET_CACHE_CONTROL);
		expect(reply.headers.get("Content-Disposition")).toBe(`inline; filename="avatar (thumb).webp"; filename*=UTF-8''avatar%20(thumb).webp`);
		expect(reply.sentBody).toBe(stream);
		await mounted.close();
	});
});
