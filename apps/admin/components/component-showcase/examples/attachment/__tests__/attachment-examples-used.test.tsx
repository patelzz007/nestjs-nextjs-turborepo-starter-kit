// @vitest-environment jsdom
// The composer's attachment tray: the paperclip attaches the next file until every file is in, each chip's remove
// takes its file out, and the tray goes away once it is empty.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { Attachment2Example } from "../attachment-2";
import { Attachment5Example } from "../attachment-5";

/** More presses than there are sample files, so the loop always reaches the end. */
const MAX_ATTACH_PRESSES = 20;

afterEach((): void => {
	cleanup();
});

function click(element: HTMLElement): void {
	act((): void => {
		fireEvent.click(element);
	});
}

describe("Attachment2Example", () => {
	installJsdomUiShims();

	it("attaches every file, then removes each one until the tray is gone", () => {
		render(<Attachment2Example />, { wrapper: UiKitTestProviders });
		const attach = screen.getByRole("button", { name: "Attach a file" });

		for (let press = 0; press < MAX_ATTACH_PRESSES && !attach.hasAttribute("disabled"); press += 1) {
			click(attach);
		}
		expect(attach.hasAttribute("disabled")).toBe(true);

		for (const remove of screen.getAllByRole("button", { name: /^Remove / })) {
			click(remove);
		}
		expect(screen.queryByRole("group", { name: "Attached files" })).toBeNull();
		expect(attach.hasAttribute("disabled")).toBe(false);
	});
});

describe("Attachment5Example", () => {
	installJsdomUiShims();

	it("retries the failed upload to done, then empties the queue", () => {
		render(<Attachment5Example />, { wrapper: UiKitTestProviders });

		const [retry] = screen.getAllByRole("button", { name: /^Retry / });
		click(retry ?? document.body);
		expect(screen.queryByRole("button", { name: /^Retry / })).toBeNull();

		for (const remove of screen.getAllByRole("button", { name: /^(Remove|Cancel upload of) / })) {
			click(remove);
		}
		expect(screen.getByText("Nothing left in the queue.")).toBeTruthy();
	});
});
