// @vitest-environment jsdom
// The code block at its edges. Its hooks are refused outside a block. The copy button copies nothing from an empty
// block or without a clipboard, hands an Error rejection on as it is, wraps any other, and drops its failed state after
// a while; the download
// button saves nothing from an empty block; a file is named by its language's extension, or `txt`. A prevented expand
// press, and a controlled `expanded`, leave the block as it is. A row drawn on its own has no id without a base, no
// click without a select handler, and a folded chip with no toggle handler. The surface stays quiet in production,
// keeps the active line when the pointer leaves the rows for the gutter, and walks a selectable block given no lines
// without failing, numbering it from its start line. A stream warns once when its transformers change identity, shows its highlighted part plus the plain rest,
// and drops a highlight that arrives for code already replaced. A folded start that is not a region is ignored, folds
// toggle from `useCodeBlockFolding`, and an empty block's gutter counts from its start line.
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
	CodeBlock,
	CodeBlockContent,
	CodeBlockCopyButton,
	CodeBlockDownloadButton,
	CodeBlockExpandButton,
	useCodeBlockConfig,
	useCodeBlockFolding,
	useCodeBlockSelection,
	type CodeBlockLine,
} from "@workspace/ui/components/code-block";
import { extensionFor } from "../code-block-controls";
import { CodeBlockLineRow } from "../code-block-line";
import { COPY_FAILED_FEEDBACK_MS } from "../code-block-styles";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";

const LABELS = UI_KIT_LABELS_EN.codeBlock;
const NESTED = "function f() {\n  return 1;\n}";
const SIX_LINES = "1\n2\n3\n4\n5\n6";
const MAX_LINES = 3;
const START_LINE = 7;
const SHIKI_WAIT = { timeout: 30_000 };
const ROW: CodeBlockLine = { number: 2, text: "  return 1;", tokens: [{ content: "  return 1;" }] };

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

function rows(container: HTMLElement): number {
	return container.querySelectorAll("[data-code-line]").length;
}

describe("code block hooks outside a block", () => {
	it("refuses each hook", (): void => {
		vi.spyOn(console, "error").mockImplementation((): void => undefined);

		expect((): void => {
			renderHook((): void => {
				useCodeBlockConfig();
			});
		}).toThrow("useCodeBlockConfig must be used within a CodeBlock");
		expect((): void => {
			renderHook((): void => {
				useCodeBlockFolding();
			});
		}).toThrow("useCodeBlockFolding must be used within a CodeBlock");
		expect((): void => {
			renderHook((): void => {
				useCodeBlockSelection();
			});
		}).toThrow("useCodeBlockSelection must be used within a CodeBlock");
	});
});

describe("code block controls", () => {
	it("copies nothing from an empty block, or where there is no clipboard", (): void => {
		const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
		vi.stubGlobal("navigator", { clipboard: { writeText } });
		render(
			<CodeBlock code="" highlight={false}>
				<CodeBlockCopyButton />
			</CodeBlock>,
			{ wrapper: UiKitTestProviders },
		);
		fireEvent.click(screen.getByRole("button", { name: LABELS.copy }));
		expect(writeText).not.toHaveBeenCalled();
		cleanup();

		vi.stubGlobal("navigator", undefined);
		render(
			<CodeBlock code="x" highlight={false}>
				<CodeBlockCopyButton />
			</CodeBlock>,
			{ wrapper: UiKitTestProviders },
		);
		expect((): void => {
			fireEvent.click(screen.getByRole("button", { name: LABELS.copy }));
		}).not.toThrow();
	});

	it("hands an Error rejection on as it is", async (): Promise<void> => {
		const denied = new Error("Permission denied");
		vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn<(text: string) => Promise<void>>().mockRejectedValue(denied) } });
		const onCopyError = vi.fn<(error: Error) => void>();
		render(
			<CodeBlock code="x" highlight={false}>
				<CodeBlockCopyButton onCopyError={onCopyError} />
			</CodeBlock>,
			{ wrapper: UiKitTestProviders },
		);
		fireEvent.click(screen.getByRole("button", { name: LABELS.copy }));

		await waitFor((): void => {
			expect(onCopyError).toHaveBeenCalledWith(denied);
		});
	});

	it("wraps a non-Error rejection, and drops the failed state after a while", async (): Promise<void> => {
		vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn<(text: string) => Promise<void>>().mockRejectedValue("denied") } });
		const onCopyError = vi.fn<(error: Error) => void>();
		render(
			<CodeBlock code="x" highlight={false}>
				<CodeBlockCopyButton onCopyError={onCopyError} />
			</CodeBlock>,
			{ wrapper: UiKitTestProviders },
		);
		vi.useFakeTimers();
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: LABELS.copy }));
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(onCopyError.mock.lastCall?.at(0)?.message).toBe("Clipboard write failed");
		const failedMarkup = document.body.innerHTML;

		act((): void => {
			vi.advanceTimersByTime(COPY_FAILED_FEEDBACK_MS);
		});
		// The failed feedback is gone: the button draws as it did before the press.
		expect(document.body.innerHTML).not.toBe(failedMarkup);
	});

	it("saves nothing from an empty block, and names a file by its language", (): void => {
		const createObjectURL = vi.fn<(blob: Blob) => string>().mockReturnValue("blob:x");
		vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL: vi.fn() });
		render(
			<CodeBlock code="" highlight={false}>
				<CodeBlockDownloadButton />
			</CodeBlock>,
			{ wrapper: UiKitTestProviders },
		);
		fireEvent.click(screen.getByRole("button", { name: LABELS.download }));
		expect(createObjectURL).not.toHaveBeenCalled();

		expect(extensionFor("typescript")).toBe("ts");
		expect(extensionFor("klingon")).toBe("txt");
		expect(extensionFor("constructor")).toBe("txt");
		expect(extensionFor(undefined)).toBe("txt");
	});

	it("leaves the block as it is for a prevented expand press, and for a controlled expanded", (): void => {
		function preventExpand(event: React.MouseEvent<HTMLButtonElement>): void {
			event.preventDefault();
		}
		const { container } = render(
			<CodeBlock code={SIX_LINES} highlight={false} maxLines={MAX_LINES}>
				<CodeBlockExpandButton onClick={preventExpand} />
			</CodeBlock>,
			{ wrapper: UiKitTestProviders },
		);
		fireEvent.click(screen.getByRole("button", { name: LABELS.showMore }));
		expect(screen.getByRole("button", { name: LABELS.showMore })).toBeTruthy();
		cleanup();

		const onExpandedChange = vi.fn<(expanded: boolean) => void>();
		render(
			<CodeBlock code={SIX_LINES} highlight={false} maxLines={MAX_LINES} expanded={false} onExpandedChange={onExpandedChange}>
				<CodeBlockExpandButton />
			</CodeBlock>,
			{ wrapper: UiKitTestProviders },
		);
		fireEvent.click(screen.getByRole("button", { name: LABELS.showMore }));
		expect(onExpandedChange).toHaveBeenCalledWith(true);
		expect(screen.getByRole("button", { name: LABELS.showMore })).toBeTruthy();
		expect(container).toBeDefined();
	});
});

describe("a row drawn on its own", () => {
	it("has no id without a base, no click without a select handler, and an inert folded chip without a toggle", (): void => {
		const { container } = render(
			<pre>
				<code>
					<CodeBlockLineRow line={ROW} selectable selected={false} focusMode={false} active={false} caret={false} labels={LABELS} foldRegion={{ start: 2, end: 4 }} folded />
				</code>
			</pre>,
		);
		const row = container.querySelector<HTMLElement>("[data-code-line]");

		expect(row?.id).toBe("");
		expect(container.querySelector("[data-slot=code-block-fold-toggle]")).toBeNull();
		const chip = screen.getByRole("button", { name: LABELS.unfoldHiddenLines(2) });
		expect((): void => {
			fireEvent.click(chip);
			if (row !== null) {
				fireEvent.click(row);
			}
		}).not.toThrow();
	});
});

describe("code block surface", () => {
	it("stays quiet in production about a content part behind a component boundary", (): void => {
		vi.stubEnv("NODE_ENV", "production");
		const error = vi.spyOn(console, "error").mockImplementation((): void => undefined);
		function Hidden(): React.JSX.Element {
			return <CodeBlockContent />;
		}
		render(
			<CodeBlock code="x" highlight={false}>
				<Hidden />
			</CodeBlock>,
			{ wrapper: UiKitTestProviders },
		);

		expect(error).not.toHaveBeenCalled();
	});

	it("keeps the active line when the pointer leaves the rows for the gutter, and walks an empty block", (): void => {
		const { container } = render(<CodeBlock code={SIX_LINES} highlight={false} selectable />, { wrapper: UiKitTestProviders });
		const row = container.querySelector("[data-code-line]");
		const pre = container.querySelector("pre");
		if (row === null || pre === null) {
			throw new Error("no rows");
		}
		fireEvent.pointerOver(row);
		fireEvent.pointerOver(pre);
		expect(container.querySelectorAll("[data-active]").length).toBe(1);
		cleanup();

		// Pre-highlighted lines can be none at all (code always has at least its one blank line).
		const empty = render(<CodeBlock lines={[]} selectable showLineNumbers startLine={START_LINE} />, { wrapper: UiKitTestProviders });
		const viewport = empty.container.querySelector<HTMLElement>("[data-slot=code-block-viewport]");
		if (viewport === null) {
			throw new Error("no viewport");
		}
		for (const key of ["Home", "End", "ArrowDown"]) {
			fireEvent.keyDown(viewport, { key });
		}
		expect(rows(empty.container)).toBe(0);
	});
});

describe("code block document", () => {
	it("warns once when a stream's transformers change identity", (): void => {
		const warn = vi.spyOn(console, "warn").mockImplementation((): void => undefined);
		const { rerender } = render(<CodeBlock code="a" highlight={false} streaming transformers={[]} />, { wrapper: UiKitTestProviders });
		rerender(<CodeBlock code="a\nb" highlight={false} streaming transformers={[]} />);
		rerender(<CodeBlock code="a\nb\nc" highlight={false} streaming transformers={[]} />);

		expect(warn).toHaveBeenCalledTimes(1);
	});

	it("shows the highlighted part of a stream plus the plain rest, and drops a highlight for replaced code", async (): Promise<void> => {
		const { container, rerender } = render(<CodeBlock code="const a = 1;" language="ts" streaming />, { wrapper: UiKitTestProviders });
		await waitFor((): void => {
			expect(container.querySelector("[data-code-line] [style]")).not.toBeNull();
		}, SHIKI_WAIT);

		rerender(<CodeBlock code={"const a = 1;\nconst b = 2;"} language="ts" streaming />);
		expect(rows(container)).toBe(2);
		rerender(<CodeBlock code="let z = 9;" language="ts" streaming />);
		expect(container.textContent).toContain("let z = 9;");
		await waitFor((): void => {
			expect(container.querySelector("[data-code-line] [style]")?.textContent).toBe("let");
		}, SHIKI_WAIT);
	});

	it("ignores a folded start that is not a region, toggles folds from the hook, and numbers an empty block from its start", (): void => {
		let folding: ReturnType<typeof useCodeBlockFolding> | null = null;
		function FoldProbe(): null {
			folding = useCodeBlockFolding();
			return null;
		}
		const { container } = render(
			<CodeBlock code={NESTED} highlight={false} foldable defaultFolded={[99]}>
				<FoldProbe />
				<CodeBlockContent />
			</CodeBlock>,
			{ wrapper: UiKitTestProviders },
		);
		expect(rows(container)).toBe(3);

		// The region is the body (line 2): the closing brace is back at the opener's indent and stays.
		act((): void => {
			folding?.toggleFold(1);
		});
		expect(rows(container)).toBe(2);
		act((): void => {
			folding?.toggleFold(1);
		});
		expect(rows(container)).toBe(3);
		cleanup();

		const empty = render(<CodeBlock code="" highlight={false} showLineNumbers startLine={START_LINE} />, { wrapper: UiKitTestProviders });
		expect(empty.container.querySelector("pre")?.getAttribute("style")).toContain(`cb-line ${String(START_LINE - 1)}`);
	});
});
