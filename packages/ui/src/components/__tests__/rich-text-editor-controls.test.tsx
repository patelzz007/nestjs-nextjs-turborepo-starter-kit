// @vitest-environment jsdom
// Every toolbar control applied to the selected words, the table controls inside a table, and the two popover forms:
// a link refused until it is a full https:// address then applied to the selection, and the one call-to-action
// button that needs its words, after which the control says the message already holds one.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { JSONContent } from "@tiptap/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RichTextEditor, useRichTextEditor } from "@workspace/ui/components/rich-text-editor";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { installEditorLayout } from "@workspace/ui/testing/editor-layout";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";

type Editor = NonNullable<ReturnType<typeof useRichTextEditor>>;

const INITIAL: JSONContent = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello there" }] }] };

const FORMATTING_CONTROLS: readonly string[] = [
	"Bold",
	"Italic",
	"Underline",
	"Strikethrough",
	"Inline code",
	"Heading",
	"Subheading",
	"Bulleted list",
	"Numbered list",
	"Quote",
	"Code block",
	// The divider replaces the selected words; undo brings them back (redo first, while there is nothing to redo).
	"Divider",
	"Redo",
	"Undo",
];

const TABLE_CONTROLS: readonly string[] = ["Insert table", "Add row", "Add column", "Delete table"];

interface HarnessProps {
	readonly onReady: (editor: Editor) => void;
}

function Harness({ onReady }: HarnessProps): React.JSX.Element {
	const editor = useRichTextEditor({ initialContent: INITIAL, onChange: noop, placeholder: "Write", label: "Message" });
	React.useEffect((): void => {
		if (editor !== null) {
			onReady(editor);
		}
	}, [editor, onReady]);
	return (
		<RichTextEditor editor={editor}>
			<RichTextEditor.Toolbar>
				<RichTextEditor.ControlsGroup>
					<RichTextEditor.Bold />
					<RichTextEditor.Italic />
					<RichTextEditor.Underline />
					<RichTextEditor.Strikethrough />
					<RichTextEditor.Code />
					<RichTextEditor.H2 />
					<RichTextEditor.H3 />
					<RichTextEditor.BulletList />
					<RichTextEditor.OrderedList />
					<RichTextEditor.Blockquote />
					<RichTextEditor.CodeBlock />
					<RichTextEditor.Hr />
					<RichTextEditor.Table />
					<RichTextEditor.AddRow />
					<RichTextEditor.AddColumn />
					<RichTextEditor.DeleteTable />
					<RichTextEditor.Link />
					<RichTextEditor.Unlink />
					<RichTextEditor.CallToAction />
					<RichTextEditor.Undo />
					<RichTextEditor.Redo />
				</RichTextEditor.ControlsGroup>
			</RichTextEditor.Toolbar>
			<RichTextEditor.Content />
		</RichTextEditor>
	);
}

function noop(): void {
	// the document is read from the editor itself
}

const ready: { editor: Editor | null } = { editor: null };

function keepEditor(editor: Editor): void {
	ready.editor = editor;
}

function selectEverything(): void {
	act((): void => {
		ready.editor?.commands.selectAll();
	});
}

function press(name: string): void {
	const control = screen.getByRole("button", { name });
	act((): void => {
		fireEvent.click(control);
	});
}

// jsdom does no layout: inserting a block or a link scrolls the editor to the selection.
let restoreLayout: () => void = noop;

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
	restoreLayout = installEditorLayout();
	ready.editor = null;
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	restoreLayout();
});

async function renderEditor(): Promise<void> {
	render(<Harness onReady={keepEditor} />, { wrapper: UiKitTestProviders });
	await waitFor((): void => {
		expect(ready.editor).not.toBeNull();
	});
}

describe("RichTextEditor controls", () => {
	it("applies every formatting control to the selected words", async () => {
		await renderEditor();

		for (const name of FORMATTING_CONTROLS) {
			selectEverything();
			press(name);
		}

		expect(ready.editor?.getText()).toContain("Hello there");
	});

	it("inserts a table, grows it by a row and a column, and deletes it", async () => {
		await renderEditor();

		for (const name of TABLE_CONTROLS) {
			press(name);
		}

		expect(ready.editor?.isActive("table")).toBe(false);
	});

	it("refuses a link until it is a full https:// address, then links and unlinks the selection", async () => {
		await renderEditor();
		selectEverything();

		press("Link");
		const address = screen.getByLabelText("Link", { selector: "input" });
		fireEvent.change(address, { target: { value: "http://plain" } });
		expect(screen.getByText("Use a full https:// link.")).toBeTruthy();
		fireEvent.submit(address);
		expect(ready.editor?.isActive("link")).toBe(false);

		fireEvent.change(address, { target: { value: "https://example.com/menu" } });
		act((): void => {
			fireEvent.submit(address);
		});
		selectEverything();
		expect(ready.editor?.isActive("link")).toBe(true);

		press("Remove link");
		expect(ready.editor?.isActive("link")).toBe(false);
	});

	it("adds the one call-to-action button once it has words, then says the message holds one", async () => {
		await renderEditor();

		press("Add a button");
		const words = screen.getByLabelText("Button text");
		const address = screen.getByLabelText("Link", { selector: "input" });
		fireEvent.change(address, { target: { value: "https://example.com" } });
		fireEvent.submit(address);
		expect(ready.editor?.getJSON().content.some((node) => node.type === "callToAction")).toBe(false);

		fireEvent.change(words, { target: { value: "See the menu" } });
		act((): void => {
			fireEvent.submit(address);
		});

		await waitFor((): void => {
			expect(screen.getByRole("button", { name: "Add a button" }).getAttribute("title")).toBe("A message holds one button");
		});
	});
});
