// @vitest-environment jsdom
// The rich-text editor at its edges. A part used outside the editor says so. An editor started with no document shows
// its placeholder, and an invalid one marks its frame. The footer counts the characters against the limit. Pressing a
// control keeps the editor's selection (the press never takes focus). Redo puts back what undo took. A control pressed
// after the editor was destroyed (before any render caught up) does nothing. The picture form refuses to submit
// without a file, clears its file when the picker comes back empty (or reports no list at all), and says a generic
// sentence when the upload fails with something that is not an Error.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { JSONContent } from "@tiptap/react";
import * as React from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { RichTextEditor, useRichTextEditor, type UploadedPicture } from "@workspace/ui/components/rich-text-editor";
import { installEditorLayout } from "@workspace/ui/testing/editor-layout";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";

type Editor = NonNullable<ReturnType<typeof useRichTextEditor>>;

const INITIAL: JSONContent = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello there" }] }] };
const LIMIT = 100;
const GENERIC_UPLOAD_ERROR = "The picture could not be uploaded. Try another one.";

function noop(): void {
	// The edges here do not read the document's changes.
}

interface HarnessProps {
	readonly initialContent?: JSONContent | null;
	readonly invalid?: boolean;
	readonly disabled?: boolean;
	readonly upload?: (file: File) => Promise<UploadedPicture>;
	readonly onReady?: (editor: Editor) => void;
}

function Harness({ initialContent = INITIAL, invalid = false, disabled = false, upload, onReady = noop }: HarnessProps): React.JSX.Element {
	const editor = useRichTextEditor({ initialContent, onChange: noop, placeholder: "Write your message", label: "Message" });
	const [renders, setRenders] = React.useState(0);
	const rerender = React.useCallback((): void => {
		setRenders((count) => count + 1);
	}, []);
	React.useEffect((): void => {
		if (editor !== null) {
			onReady(editor);
		}
	}, [editor, onReady]);
	return (
		<RichTextEditor editor={editor} invalid={invalid} disabled={disabled} className={`renders-${String(renders)}`}>
			<button type="button" onClick={rerender}>
				Re-render
			</button>
			<RichTextEditor.Toolbar>
				<RichTextEditor.ControlsGroup>
					<RichTextEditor.Bold />
					<RichTextEditor.Link />
					<RichTextEditor.CallToAction />
					<RichTextEditor.Undo />
					<RichTextEditor.Redo />
					{upload === undefined ? null : <RichTextEditor.Picture upload={upload} accept="image/webp" />}
				</RichTextEditor.ControlsGroup>
			</RichTextEditor.Toolbar>
			<RichTextEditor.Content />
			<RichTextEditor.Footer limit={LIMIT} />
		</RichTextEditor>
	);
}

async function renderReady(props: HarnessProps = {}): Promise<Editor> {
	const editors: Editor[] = [];
	function collect(editor: Editor): void {
		editors.push(editor);
	}
	render(<Harness {...props} onReady={collect} />, { wrapper: UiKitTestProviders });
	await waitFor((): void => {
		expect(editors.length).toBeGreaterThan(0);
	});
	const editor = editors.at(-1);
	if (editor === undefined) {
		throw new Error("the editor never started");
	}
	return editor;
}

function control(name: string): HTMLElement {
	return screen.getByRole("button", { name });
}

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

let restoreLayout: () => void = noop;
beforeAll((): void => {
	restoreLayout = installEditorLayout();
});
afterAll((): void => {
	restoreLayout();
});

describe("RichTextEditor edges", () => {
	it("refuses a part used outside the editor", (): void => {
		vi.spyOn(console, "error").mockImplementation(noop);

		expect((): void => {
			render(<RichTextEditor.Footer limit={LIMIT} />);
		}).toThrow("RichTextEditor parts must be used inside <RichTextEditor>");
	});

	it("starts empty on its placeholder with no document, marks an invalid frame, and counts the characters", async (): Promise<void> => {
		const editor = await renderReady({ initialContent: null, invalid: true });

		expect(editor.isEmpty).toBe(true);
		expect(document.querySelector('[data-slot="rich-text-editor"]')?.hasAttribute("data-invalid")).toBe(true);
		expect(document.querySelector('[data-slot="rich-text-editor-footer"]')?.textContent).toBe(`0 / ${String(LIMIT)}`);
		cleanup();

		await renderReady();
		expect(document.querySelector('[data-slot="rich-text-editor-footer"]')?.textContent).toBe(`${String("Hello there".length)} / ${String(LIMIT)}`);
	});

	it("keeps the editor's selection when a control is pressed", async (): Promise<void> => {
		await renderReady();

		// fireEvent returns false once the handler prevented the default (focus moving to the button).
		expect(fireEvent.mouseDown(control("Bold"))).toBe(false);
	});

	it("puts back with redo what undo took", async (): Promise<void> => {
		const editor = await renderReady();
		act((): void => {
			editor.commands.selectAll();
			fireEvent.click(control("Bold"));
		});
		expect(editor.isActive("bold")).toBe(true);

		act((): void => {
			fireEvent.click(control("Undo"));
		});
		expect(editor.getHTML()).not.toContain("<strong>");
		await waitFor((): void => {
			expect(control("Redo").hasAttribute("disabled")).toBe(false);
		});

		act((): void => {
			fireEvent.click(control("Redo"));
		});
		expect(editor.getHTML()).toContain("<strong>");
	});

	it("ignores a press after the editor was destroyed, and turns the controls off on the next render", async (): Promise<void> => {
		const editor = await renderReady({ upload: vi.fn<(file: File) => Promise<UploadedPicture>>() });
		const chain = vi.spyOn(editor, "chain");
		act((): void => {
			editor.destroy();
		});

		act((): void => {
			fireEvent.click(control("Bold"));
		});
		expect(chain).not.toHaveBeenCalled();

		// The owner re-renders: every control reads the destroyed editor as off, and the footer (whose count went with
		// the editor's storage) steps aside instead of crashing the page.
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Re-render" }));
		});
		expect(control("Bold").hasAttribute("disabled")).toBe(true);
		expect(control("Link").hasAttribute("disabled")).toBe(true);
		expect(control("Add a button")).not.toBeNull();
		expect(control("Add a picture")).not.toBeNull();
		expect(document.querySelector('[data-slot="rich-text-editor-footer"]')).toBeNull();
	});
});

describe("RichTextEditor.Picture edges", () => {
	async function openPicture(upload: (file: File) => Promise<UploadedPicture>): Promise<void> {
		await renderReady({ upload });
		await waitFor((): void => {
			expect(control("Add a picture").hasAttribute("disabled")).toBe(false);
		});
		act((): void => {
			fireEvent.click(control("Add a picture"));
		});
	}

	function pictureForm(): HTMLFormElement {
		const form = screen.getByLabelText("Picture").closest("form");
		if (form === null) {
			throw new Error("no picture form");
		}
		return form;
	}

	it("does not upload without a file, and clears the file when the picker comes back empty or with no list", async (): Promise<void> => {
		const upload = vi.fn<(file: File) => Promise<UploadedPicture>>();
		await openPicture(upload);
		act((): void => {
			fireEvent.change(screen.getByLabelText(/Describe it/u), { target: { value: "A cake" } });
		});
		act((): void => {
			fireEvent.submit(pictureForm());
		});
		expect(upload).not.toHaveBeenCalled();

		const picker = screen.getByLabelText("Picture");
		act((): void => {
			fireEvent.change(picker, { target: { files: [new File(["x"], "cake.webp", { type: "image/webp" })] } });
		});
		expect(screen.getByRole("button", { name: "Add picture" }).hasAttribute("disabled")).toBe(false);

		act((): void => {
			fireEvent.change(picker, { target: { files: [] } });
		});
		expect(screen.getByRole("button", { name: "Add picture" }).hasAttribute("disabled")).toBe(true);

		act((): void => {
			fireEvent.change(picker, { target: { files: [new File(["x"], "cake.webp", { type: "image/webp" })] } });
		});
		// The DOM types an input's file list as nullable; a picker that reports none chooses nothing.
		Object.defineProperty(picker, "files", { configurable: true, value: null });
		act((): void => {
			fireEvent.change(picker);
		});
		expect(screen.getByRole("button", { name: "Add picture" }).hasAttribute("disabled")).toBe(true);
	});

	it("says a generic sentence when the upload fails with something that is not an Error", async (): Promise<void> => {
		const upload = vi.fn<(file: File) => Promise<UploadedPicture>>().mockRejectedValue("offline");
		await openPicture(upload);
		act((): void => {
			fireEvent.change(screen.getByLabelText("Picture"), { target: { files: [new File(["x"], "cake.webp", { type: "image/webp" })] } });
			fireEvent.change(screen.getByLabelText(/Describe it/u), { target: { value: "A cake" } });
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Add picture" }));
		});

		await waitFor((): void => {
			expect(screen.getByRole("alert").textContent).toBe(GENERIC_UPLOAD_ERROR);
		});
	});
});
