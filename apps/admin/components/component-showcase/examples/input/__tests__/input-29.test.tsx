// @vitest-environment jsdom
// The volume slider reads its new position back beside its label.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { Input29Example } from "@/components/component-showcase/examples/input/input-29";

afterEach((): void => {
	cleanup();
});

describe("Input29Example", (): void => {
	it("shows the volume the slider is moved to", (): void => {
		render(<Input29Example />, { wrapper: UiKitTestProviders });

		fireEvent.change(screen.getByLabelText("Volume"), { target: { value: "70" } });

		expect(screen.getByText("70")).toBeTruthy();
	});
});
