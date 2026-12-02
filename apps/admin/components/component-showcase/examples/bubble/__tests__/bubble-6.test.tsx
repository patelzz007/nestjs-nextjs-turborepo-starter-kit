// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { describe, expect, it } from "vitest";

import { Bubble6Example } from "@/components/component-showcase/examples/bubble/bubble-6";

describe("Bubble6Example", (): void => {
	it("answers the picked option with the reply that option earns and drops the choices", (): void => {
		render(<Bubble6Example />, { wrapper: UiKitTestProviders });
		expect(screen.getByRole("link", { name: "Open the failed invoice log" })).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Hold them until I check the addresses" }));

		expect(screen.getByText("Held. Neither invoice sends until you confirm the addresses.")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Retry both invoices now" })).toBeNull();
		expect(screen.queryByRole("link", { name: "Open the failed invoice log" })).toBeNull();
	});
});
