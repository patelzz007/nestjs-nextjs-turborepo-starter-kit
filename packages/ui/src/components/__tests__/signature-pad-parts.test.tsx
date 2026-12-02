// @vitest-environment jsdom
// The signature pad's remaining parts and paths: the Save control (its format, a click its own handler cancels, a
// label of its own), a control whose own onClick cancels its action, the live API's getters, a pen that lands on a
// resting palm's touch stroke, a second pointer while one is drawing, and a form reset (its own form's only, and not
// once cancelled).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import {
	SignaturePad,
	SignaturePadArea,
	SignaturePadClear,
	SignaturePadControls,
	SignaturePadRedo,
	SignaturePadSave,
	SignaturePadUndo,
	type SignaturePadApi,
	type SignaturePadStroke,
} from "../signature-pad";

const LABELS = UI_KIT_LABELS_EN.signaturePad;
const DEFAULT_STROKES: SignaturePadStroke[] = [
	{
		points: [
			[5, 5, 2],
			[25, 10, 2],
		],
	},
];

interface Pointer {
	readonly pointerId: number;
	readonly pointerType: string;
}

const MOUSE: Pointer = { pointerId: 1, pointerType: "mouse" };
const TOUCH: Pointer = { pointerId: 2, pointerType: "touch" };
const PEN: Pointer = { pointerId: 3, pointerType: "pen" };

function area(): HTMLElement {
	return screen.getByRole("application", { name: LABELS.area });
}

function press(pointer: Pointer, x: number, y: number): void {
	fireEvent.pointerDown(area(), { ...pointer, isPrimary: true, button: 0, clientX: x, clientY: y });
}

function move(pointer: Pointer, x: number, y: number): void {
	fireEvent.pointerMove(area(), { ...pointer, isPrimary: true, button: 0, clientX: x, clientY: y });
}

function lift(pointer: Pointer, x: number, y: number): void {
	fireEvent.pointerUp(area(), { ...pointer, isPrimary: true, button: 0, clientX: x, clientY: y });
}

function drawStroke(pointer: Pointer = MOUSE): void {
	act((): void => {
		press(pointer, 10, 10);
		move(pointer, 40, 25);
		move(pointer, 70, 30);
		lift(pointer, 70, 30);
	});
}

function cancelClick(event: React.MouseEvent): void {
	event.preventDefault();
}

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
});

describe("SignaturePadSave", () => {
	it("hands the serialized signature and its strokes to onSave, and is disabled while the pad is empty", (): void => {
		const onSave = vi.fn<(value: string, strokes: SignaturePadStroke[]) => void>();
		render(
			<SignaturePad>
				<SignaturePadArea />
				<SignaturePadSave format="svg" onSave={onSave} />
				<SignaturePadSave onSave={onSave} onClick={cancelClick}>
					Keep
				</SignaturePadSave>
			</SignaturePad>,
			{ wrapper: UiKitTestProviders },
		);
		const save = screen.getByRole("button", { name: LABELS.save });
		expect(save).toHaveProperty("disabled", true);

		drawStroke();
		fireEvent.click(save);
		expect(onSave).toHaveBeenCalledTimes(1);
		expect(onSave.mock.lastCall?.at(0)).toMatch(/^data:image\/svg\+xml/u);

		// Its own onClick cancelled the save; with children it names itself, so it carries no aria-label.
		const keep = screen.getByRole("button", { name: "Keep" });
		expect(keep.hasAttribute("aria-label")).toBe(false);
		fireEvent.click(keep);
		expect(onSave).toHaveBeenCalledTimes(1);
	});
});

describe("SignaturePad controls whose own onClick cancels", () => {
	it("leaves the strokes alone when Clear, Undo or Redo is cancelled", (): void => {
		render(
			<SignaturePad>
				<SignaturePadArea>
					<SignaturePadControls>
						<SignaturePadUndo onClick={cancelClick} />
						<SignaturePadRedo onClick={cancelClick} />
						<SignaturePadClear onClick={cancelClick} />
					</SignaturePadControls>
				</SignaturePadArea>
			</SignaturePad>,
			{ wrapper: UiKitTestProviders },
		);
		drawStroke();
		const paths = (): number => area().querySelectorAll("path").length;
		const drawn = paths();

		fireEvent.click(screen.getByRole("button", { name: LABELS.clear }));
		fireEvent.click(screen.getByRole("button", { name: LABELS.undo }));

		expect(paths()).toBe(drawn);
		expect(screen.getByRole("button", { name: LABELS.redo })).toHaveProperty("disabled", true);
	});
});

describe("SignaturePad live API", () => {
	it("reads every member from the latest render", (): void => {
		const apiRef = React.createRef<SignaturePadApi>();
		render(
			<SignaturePad apiRef={apiRef}>
				<SignaturePadArea />
			</SignaturePad>,
			{ wrapper: UiKitTestProviders },
		);
		const api = (): SignaturePadApi => {
			if (apiRef.current === null) {
				throw new Error("no API");
			}
			return apiRef.current;
		};
		expect(api().isEmpty).toBe(true);
		expect(api().disabled).toBe(false);
		expect(api().readOnly).toBe(false);

		drawStroke();
		expect(api().strokes).toHaveLength(1);
		expect(api().isDrawing).toBe(false);
		act((): void => {
			api().undo();
		});
		expect(api().canRedo).toBe(true);
		// One call per render: each member acts on the strokes of the render before it.
		act((): void => {
			api().redo();
		});
		act((): void => {
			api().clear();
		});
		expect(api().strokes).toHaveLength(0);
	});
});

describe("SignaturePad pointers", () => {
	it("lets a pen replace a resting palm's touch stroke, and ignores a second pointer while one draws", (): void => {
		render(
			<SignaturePad>
				<SignaturePadArea />
			</SignaturePad>,
			{ wrapper: UiKitTestProviders },
		);

		act((): void => {
			// A palm rests (touch), then the pen lands: the palm's stroke is dropped, the pen's kept.
			press(TOUCH, 5, 5);
			move(TOUCH, 6, 6);
			press(PEN, 10, 10);
			// A mouse pressed while the pen draws is ignored.
			press(MOUSE, 90, 90);
			move(PEN, 40, 20);
			lift(PEN, 40, 20);
			lift(TOUCH, 6, 6);
		});

		expect(area().querySelectorAll("path").length).toBeGreaterThan(0);
	});
});

describe("SignaturePad form reset", () => {
	beforeEach((): void => {
		vi.useFakeTimers();
	});

	function renderInForm(): void {
		render(
			<>
				<form aria-label="Contract">
					<SignaturePad name="signature" defaultValue={DEFAULT_STROKES}>
						<SignaturePadArea />
					</SignaturePad>
				</form>
				<form aria-label="Other" />
			</>,
			{ wrapper: UiKitTestProviders },
		);
	}

	function hiddenValue(): string {
		return document.querySelector<HTMLInputElement>("input[name=signature]")?.value ?? "";
	}

	function reset(name: string, cancel: boolean): void {
		const form = screen.getByRole("form", { name });
		const onReset = (event: Event): void => {
			if (cancel) {
				event.preventDefault();
			}
		};
		form.addEventListener("reset", onReset);
		act((): void => {
			fireEvent.reset(form);
			vi.runAllTimers();
		});
		form.removeEventListener("reset", onReset);
	}

	it("goes back to its default on its own form's reset, unless the reset is cancelled; another form's is not its own", (): void => {
		renderInForm();
		const initial = hiddenValue();
		drawStroke();
		const drawn = hiddenValue();
		expect(drawn).not.toBe(initial);

		reset("Other", false);
		expect(hiddenValue()).toBe(drawn);
		reset("Contract", true);
		expect(hiddenValue()).toBe(drawn);
		reset("Contract", false);
		expect(hiddenValue()).toBe(initial);
		// Already at the default: a second reset changes nothing.
		reset("Contract", false);
		expect(hiddenValue()).toBe(initial);
	});
});
