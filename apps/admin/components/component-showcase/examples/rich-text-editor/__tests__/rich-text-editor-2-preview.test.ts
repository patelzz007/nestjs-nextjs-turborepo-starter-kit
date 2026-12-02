// The live preview draws only a document the shared schema accepts; anything else the editor hands over draws nothing.
import { describe, expect, it } from "vitest";

import { previewDocument } from "@/components/component-showcase/examples/rich-text-editor/rich-text-editor-2";

describe("previewDocument", (): void => {
	it("keeps a valid document and drops one the schema refuses", (): void => {
		const valid = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }] };

		expect(previewDocument(valid)).toEqual(valid);
		expect(previewDocument({ type: "spreadsheet" })).toBeNull();
	});
});
