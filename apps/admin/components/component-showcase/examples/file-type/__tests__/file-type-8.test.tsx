// @vitest-environment jsdom
// The upload queue: a failed upload retried counts as uploaded, a finished or cancelled row leaves the queue, and the
// summary reads the new count (it takes focus, since the pressed button leaves with its row) down to an empty queue.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { FileType8Example } from "@/components/component-showcase/examples/file-type/file-type-8";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

afterEach((): void => {
	cleanup();
});

function press(name: string): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name }));
	});
}

describe("FileType8Example", (): void => {
	installJsdomUiShims();

	it("retries a failed upload, removes and cancels rows, and says when the queue is empty", (): void => {
		render(<FileType8Example />, { wrapper: UiKitTestProviders });
		const summary = (): string => screen.getByRole("status").textContent;
		expect(summary()).toBe("1 of 4 uploaded, 1 failed");

		press("Retry upload of brand-assets.zip");
		expect(summary()).toBe("2 of 4 uploaded");
		expect(document.activeElement).toBe(screen.getByRole("status"));

		press("Remove vendor-contract-2027.pdf");
		press("Remove brand-assets.zip");
		press("Cancel upload of q4-forecast.xlsx");
		press("Cancel upload of onboarding-walkthrough.mov");

		expect(summary()).toBe("No files in the queue.");
		expect(screen.queryByRole("group", { name: "Upload queue" })).toBeNull();
	});
});
