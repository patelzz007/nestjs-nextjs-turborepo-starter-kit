// @vitest-environment jsdom
// The signature pad's controls and handle on their quieter paths. Controls with their own content take no label of
// their own; a redo that leaves more to redo keeps focus where it was; a redo the consumer handled does nothing. The
// api's undo, redo and clear with nothing to act on change nothing. The handle stays one object across a render that
// changes nothing and is renewed when the pad is disabled. An area described by the consumer keeps that description
// ahead of its own status.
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

const FIRST: SignaturePadStroke = {
	points: [
		[10, 10, 2],
		[40, 20, 2.5],
	],
};
const SECOND: SignaturePadStroke = {
	points: [
		[50, 30, 2],
		[80, 40, 2.5],
	],
};

const PEN = { pointerId: 4, pointerType: "pen", isPrimary: true, button: 0 };
/** The two default strokes and the one drawn. */
const THREE_STROKES = 3;

afterEach((): void => {
	cleanup();
});

function preventClick(event: React.MouseEvent<HTMLElement>): void {
	event.preventDefault();
}

interface PadProps {
	readonly apiRef: React.RefObject<SignaturePadApi | null>;
	readonly disabled?: boolean;
	readonly redoClick?: ((event: React.MouseEvent<HTMLElement>) => void) | undefined;
}

function Pad({ apiRef, disabled = false, redoClick }: PadProps): React.JSX.Element {
	return (
		<SignaturePad apiRef={apiRef} defaultValue={[FIRST, SECOND]} disabled={disabled}>
			<span id="sign-hint">Sign inside the box</span>
			<SignaturePadArea aria-label="Signature" aria-describedby="sign-hint">
				<SignaturePadControls>
					<SignaturePadUndo>Back</SignaturePadUndo>
					<SignaturePadRedo onClick={redoClick}>Again</SignaturePadRedo>
					<SignaturePadClear>Wipe</SignaturePadClear>
				</SignaturePadControls>
			</SignaturePadArea>
		</SignaturePad>
	);
}

function renderPad(redoClick?: (event: React.MouseEvent<HTMLElement>) => void): React.RefObject<SignaturePadApi | null> {
	const apiRef = React.createRef<SignaturePadApi>();
	render(<Pad apiRef={apiRef} redoClick={redoClick} />, { wrapper: UiKitTestProviders });
	return apiRef;
}

function handle(apiRef: React.RefObject<SignaturePadApi | null>): SignaturePadApi {
	const current = apiRef.current;
	if (current === null) {
		throw new Error("no signature pad handle");
	}
	return current;
}

function area(): HTMLElement {
	return screen.getByRole("application", { name: "Signature" });
}

/** One pen stroke across the area, which becomes one step of history. */
function draw(): void {
	act((): void => {
		fireEvent.pointerDown(area(), { ...PEN, clientX: 10, clientY: 10, timeStamp: 0 });
		fireEvent.pointerMove(area(), { ...PEN, clientX: 60, clientY: 40, timeStamp: 16 });
		fireEvent.pointerUp(area(), { ...PEN, clientX: 60, clientY: 40, timeStamp: 32 });
	});
}

describe("SignaturePad controls with their own content", () => {
	it("take no label of their own, and a redo leaving more to redo keeps focus", (): void => {
		const apiRef = renderPad();
		const again = screen.getByRole("button", { name: "Again" });
		expect(again.hasAttribute("aria-label")).toBe(false);
		expect(screen.getByRole("button", { name: "Wipe" }).hasAttribute("aria-label")).toBe(false);

		draw();
		act((): void => {
			handle(apiRef).clear();
		});
		act((): void => {
			handle(apiRef).undo();
		});
		act((): void => {
			handle(apiRef).undo();
		});
		act((): void => {
			again.focus();
			fireEvent.click(again);
		});
		expect(handle(apiRef).strokes).toHaveLength(THREE_STROKES);
		expect(handle(apiRef).canRedo).toBe(true);
		expect(document.activeElement).toBe(again);
	});

	it("does nothing for a redo the consumer handled", (): void => {
		const apiRef = renderPad(preventClick);
		act((): void => {
			handle(apiRef).clear();
		});
		act((): void => {
			handle(apiRef).undo();
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Again" }));
		});
		expect(handle(apiRef).strokes).toEqual([FIRST, SECOND]);
	});
});

describe("SignaturePad handle", () => {
	it("changes nothing for undo, redo or clear with nothing to act on", (): void => {
		const apiRef = renderPad();
		act((): void => {
			handle(apiRef).undo();
		});
		act((): void => {
			handle(apiRef).redo();
		});
		expect(handle(apiRef).strokes).toEqual([FIRST, SECOND]);
		expect(handle(apiRef).canRedo).toBe(false);
		act((): void => {
			handle(apiRef).clear();
		});
		act((): void => {
			handle(apiRef).clear();
		});
		expect(handle(apiRef).isEmpty).toBe(true);
	});

	it("stays one object across a render that changes nothing, and is renewed when disabled", (): void => {
		const apiRef = React.createRef<SignaturePadApi>();
		const { rerender } = render(<Pad apiRef={apiRef} />, { wrapper: UiKitTestProviders });
		const before = handle(apiRef);
		rerender(<Pad apiRef={apiRef} />);
		expect(handle(apiRef)).toBe(before);
		rerender(<Pad apiRef={apiRef} disabled />);
		expect(handle(apiRef)).not.toBe(before);
		expect(handle(apiRef).disabled).toBe(true);
	});

	it("keeps the consumer's description ahead of its own status", (): void => {
		renderPad();
		expect(area().getAttribute("aria-describedby")).toMatch(/^sign-hint \S+$/u);
	});
});
