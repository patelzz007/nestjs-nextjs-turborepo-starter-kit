// @vitest-environment jsdom
// Undo and redo from the controls and the keyboard. A control that empties its side of the history hands focus to
// the area, so it does not fall to the page; a control whose click the consumer handled does nothing. ⌘Z undoes and
// ⌘⇧Z / ⌘Y redo, on the area or on a control pinned in it (focus then moves to the area); with Alt, or on a
// non-Latin layout read by the physical key, the rules hold.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import {
	SignaturePad,
	SignaturePadArea,
	SignaturePadClear,
	SignaturePadControls,
	SignaturePadRedo,
	SignaturePadUndo,
	type SignaturePadApi,
	type SignaturePadStroke,
} from "../signature-pad";

const STROKE: SignaturePadStroke = {
	points: [
		[10, 10, 2],
		[40, 20, 2.5],
	],
};

afterEach((): void => {
	cleanup();
});

function preventClick(event: React.MouseEvent<HTMLElement>): void {
	event.preventDefault();
}

function renderPad(undoClick?: (event: React.MouseEvent<HTMLElement>) => void): React.RefObject<SignaturePadApi | null> {
	const apiRef = React.createRef<SignaturePadApi>();
	render(
		<SignaturePad apiRef={apiRef} defaultValue={[STROKE]}>
			<SignaturePadArea aria-label="Signature">
				<SignaturePadControls>
					<SignaturePadUndo onClick={undoClick} />
					<SignaturePadRedo />
					<SignaturePadClear />
				</SignaturePadControls>
			</SignaturePadArea>
		</SignaturePad>,
		{ wrapper: UiKitTestProviders },
	);
	return apiRef;
}

function area(): HTMLElement {
	return screen.getByRole("application", { name: "Signature" });
}

function press(target: HTMLElement, key: string, init: Omit<KeyboardEventInit, "key"> = {}): void {
	act((): void => {
		fireEvent.keyDown(target, { key, ...init });
	});
}

describe("SignaturePad history controls", () => {
	it("hands focus to the area when undo or redo empties its side", (): void => {
		const apiRef = renderPad();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Clear signature" }));
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		});
		expect(apiRef.current?.strokes).toHaveLength(1);
		expect(document.activeElement).toBe(area());

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Redo" }));
		});
		expect(apiRef.current?.strokes).toHaveLength(0);
		expect(document.activeElement).toBe(area());
	});

	it("does nothing for a click the consumer handled", (): void => {
		const apiRef = renderPad(preventClick);
		act((): void => {
			apiRef.current?.clear();
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		});
		expect(apiRef.current?.strokes).toHaveLength(0);
	});
});

describe("SignaturePad history keys", () => {
	it("undoes and redoes from the area and from a pinned control, by letter or by physical key", (): void => {
		const apiRef = renderPad();
		act((): void => {
			apiRef.current?.clear();
		});

		// Alt turns the chord into something else.
		press(area(), "z", { metaKey: true, altKey: true });
		expect(apiRef.current?.strokes).toHaveLength(0);

		// On a pinned control: undo, then focus moves to the area.
		press(screen.getByRole("button", { name: "Redo" }), "z", { ctrlKey: true });
		expect(apiRef.current?.strokes).toHaveLength(1);
		expect(document.activeElement).toBe(area());

		// A Cyrillic layout types no Latin letter: the physical key decides.
		press(screen.getByRole("button", { name: "Clear signature" }), "я", { ctrlKey: true, shiftKey: true, code: "KeyZ" });
		expect(apiRef.current?.strokes).toHaveLength(0);

		press(area(), "z", { metaKey: true });
		press(area(), "y", { metaKey: true });
		expect(apiRef.current?.strokes).toHaveLength(0);
		// Nothing left to redo: the chord is left alone.
		press(area(), "y", { metaKey: true });
		expect(apiRef.current?.canRedo).toBe(false);
	});
});
