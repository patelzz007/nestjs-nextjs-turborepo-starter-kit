// @vitest-environment jsdom
// The examples' row renderers take any node of their tree, and a node's description, payload and hint are all
// optional: a row without them still draws its label, and draws nothing in the optional slot.
import { cleanup, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { renderTwoLineLabel } from "@/components/component-showcase/examples/cascader/cascader-11";
import { renderAssetLabel } from "@/components/component-showcase/examples/cascader/cascader-15";
import { renderMarkerLabel } from "@/components/component-showcase/examples/cascader/cascader-19";
import { renderMemberLabel } from "@/components/component-showcase/examples/cascader/cascader-5";

type MemberState = Parameters<typeof renderMemberLabel>[1];
type MarkerState = Parameters<typeof renderMarkerLabel>[1];

const LEAF_MEMBER: MemberState = { branch: false, selected: false, disabled: false, depth: 1, count: 0, path: [] };
const LEAF_MARKER: MarkerState = { branch: false, selected: false, disabled: false, depth: 1, count: 0, path: [] };

afterEach((): void => {
	cleanup();
});

describe("cascader row renderers, for a row with nothing optional", (): void => {
	it("draws the two-line label as one line when there is no description", (): void => {
		render(<div data-testid="row">{renderTwoLineLabel({ value: "x", label: "Plain" })}</div>);

		expect(screen.getByTestId("row").textContent).toBe("Plain");
		expect(screen.getByTestId("row").childElementCount).toBe(1);
	});

	it("draws an asset row without a badge when it carries no size", (): void => {
		render(<div data-testid="row">{renderAssetLabel({ value: "x", label: "notes.txt" })}</div>, { wrapper: UiKitTestProviders });

		expect(screen.getByTestId("row").textContent).toBe("notes.txt");
		expect(screen.getByTestId("row").querySelector("[data-slot=badge]")).toBeNull();
	});

	it("draws a marker leaf without a hint when it has none, and with its hint when it has one", (): void => {
		render(
			<>
				<div data-testid="bare">{renderMarkerLabel({ value: "x", label: "Done" }, LEAF_MARKER)}</div>
				<div data-testid="hinted">{renderMarkerLabel({ value: "y", label: "Blocked", data: { dot: "bg-tone-red", hint: "needs review" } }, LEAF_MARKER)}</div>
			</>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByTestId("bare").textContent).toBe("Done");
		expect(screen.getByTestId("hinted").textContent).toContain("needs review");
	});

	it("draws a person without a role chip when the row carries no member details", (): void => {
		render(<div data-testid="row">{renderMemberLabel({ value: "x", label: "Guest" }, LEAF_MEMBER)}</div>, { wrapper: UiKitTestProviders });

		expect(screen.getByTestId("row").textContent).toContain("Guest");
		expect(screen.getByTestId("row").querySelector("[data-slot=badge]")).toBeNull();
	});
});
