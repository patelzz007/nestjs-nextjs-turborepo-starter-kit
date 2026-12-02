// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { describe, expect, it } from "vitest";

import { renderFixAction } from "@/components/component-showcase/examples/code-block/code-block-11";

describe("code-block-11 renderFixAction", () => {
	it("offers a fix on a line that carries a diagnostic", () => {
		render(<>{renderFixAction({ line: 3, text: "  if (value == NaN) return 0", state: { level: "error" } })}</>, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("button", { name: "Fix line 3" })).toBeTruthy();
	});

	it("offers nothing on a clean line, highlighted or not", () => {
		expect(renderFixAction({ line: 1, text: "export function parseAmount(input: string) {" })).toBeNull();
		expect(renderFixAction({ line: 4, text: "  return value", state: { highlighted: true } })).toBeNull();
	});
});
