// A fence in a language the highlighter knows that comes back with no colour (the highlighter was not preloaded) is a
// build error, never uncoloured code on the page.
import { describe, expect, it, vi } from "vitest";

import { codeBlockProps } from "../code-block";

vi.mock("@workspace/ui/components/code-block-highlight", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/code-block-highlight")>()),
	highlightCode: (source: string): Promise<readonly { readonly tokens: readonly { readonly content: string }[]; readonly number: number; readonly text: string }[]> =>
		Promise.resolve([{ tokens: [{ content: source }], number: 1, text: source }]),
}));

describe("codeBlockProps without a highlighter", () => {
	it("refuses to ship uncoloured code", async () => {
		await expect(codeBlockProps("const a = 1;", "ts", "")).rejects.toThrow("came back unhighlighted");
	});
});
