import { FileProcessingError } from "@workspace/api-client";

import { FileUploadRejectedError } from "../../../../lib/file-upload";
import { attachErrorMessage } from "../use-comment-image-attach";

describe("attachErrorMessage", () => {
	it("asks to wait while the picture is still being checked, and to pick another when it was refused", () => {
		expect(attachErrorMessage(new FileProcessingError("timeout", "Still scanning"))).toBe("The picture is still being checked. Try again in a moment.");
		expect(attachErrorMessage(new FileProcessingError("rejected", "Infected"))).toBe("The picture was not accepted. Try a different one.");
	});

	it("says why storage refused the upload, and falls back to the general wording for anything else", () => {
		expect(attachErrorMessage(new FileUploadRejectedError(null))).toBe("Storage could not be reached. Check your connection and try again.");
		expect(attachErrorMessage(null)).toEqual(expect.any(String));
	});
});
