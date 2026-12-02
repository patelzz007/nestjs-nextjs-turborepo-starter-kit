import { describe, expect, it } from "vitest";

import { FileInUseAsBroadcastImageError } from "../errors/files.errors";

describe("files domain errors", () => {
	it("refuses to delete a picture a broadcast still shows, saying how to free it", () => {
		const error = new FileInUseAsBroadcastImageError();

		expect([error.name, error.code]).toStrictEqual(["FileInUseAsBroadcastImageError", "FILE_IN_USE_AS_BROADCAST_IMAGE"]);
		expect(error.message).toBe("This picture is in a broadcast. Remove it from the broadcast first.");
	});
});
