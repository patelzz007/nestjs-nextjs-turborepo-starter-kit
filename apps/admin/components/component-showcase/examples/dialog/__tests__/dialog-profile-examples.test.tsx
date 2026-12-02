// @vitest-environment jsdom
// The profile dialogs: Save submits the edited name and username, and the dialog closes.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { Dialog1Example } from "@/components/component-showcase/examples/dialog/dialog-1";
import { Dialog5Example } from "@/components/component-showcase/examples/dialog/dialog-5";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** One example and the button that opens its dialog. */
type ProfileDialogExample = readonly [name: string, example: () => React.JSX.Element, trigger: string];

const EXAMPLES: readonly ProfileDialogExample[] = [
	["1 basic", Dialog1Example, "Basic Dialog"],
	["5 custom close", Dialog5Example, "Custom Close Button"],
];

afterEach((): void => {
	cleanup();
});

describe("profile dialogs", (): void => {
	installJsdomUiShims();

	it.each(EXAMPLES)("%s: saves the edited profile and closes", async (_name, Example, trigger): Promise<void> => {
		render(<Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: trigger }));
		const name = await screen.findByLabelText("Name");
		fireEvent.change(name, { target: { value: "Ada Lovelace" } });
		fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

		await waitFor((): void => {
			expect(screen.queryByRole("dialog")).toBeNull();
		});
		fireEvent.click(screen.getByRole("button", { name: trigger }));
		expect(await screen.findByDisplayValue("Ada Lovelace")).toBeTruthy();
	});
});
