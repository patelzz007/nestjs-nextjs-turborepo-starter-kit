import { fireEvent, screen } from "@testing-library/react";

/** A press as a mouse makes it: the UI kit's select opens and picks on the pointer sequence, not on `click` alone. */
export function pressLikeAMouse(element: HTMLElement): void {
	fireEvent.pointerDown(element, { pointerType: "mouse", button: 0 });
	fireEvent.mouseDown(element, { button: 0 });
	fireEvent.pointerUp(element, { pointerType: "mouse", button: 0 });
	fireEvent.mouseUp(element, { button: 0 });
	fireEvent.click(element);
}

/**
 * Opens a select and picks the option named `option`, as a person would. The select is named by its label, or given
 * as its trigger when several share one label (one row of a repeated editor, say).
 */
export async function chooseOption(select: string | RegExp | HTMLElement, option: string): Promise<void> {
	pressLikeAMouse(select instanceof HTMLElement ? select : screen.getByLabelText(select));
	pressLikeAMouse(await screen.findByRole("option", { name: option }));
}
