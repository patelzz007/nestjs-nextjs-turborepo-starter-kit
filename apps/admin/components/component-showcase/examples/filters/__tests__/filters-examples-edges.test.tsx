// @vitest-environment jsdom
// The filters examples' remaining paths: the props playground's disabled bar dims, the team table sorts by its
// priority and status ladders, the channel toggles and the permission list commit as they change (and the list
// clears), a single-value spend moves its one thumb, a spend rail stays drawable for any bounds, and a restored
// saved view names its people once their names arrive.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { Filters12Example } from "../filters-12";
import { Filters4Example } from "../filters-4";
import { Filters6Example, MiniTrack } from "../filters-6";
import { Filters7Example } from "../filters-7";
import { Filters8Example } from "../filters-8";

/** Longer than the saved view's name lookup (240 ms). */
const NAME_LOOKUP_MS = 400;
const SCORE_MIN = 0;
const SCORE_MAX = 100;

afterEach((): void => {
	cleanup();
});

function press(element: HTMLElement): void {
	act((): void => {
		fireEvent.click(element);
	});
}

function newestDialog(): HTMLElement {
	const dialog = screen.getAllByRole("dialog").at(-1);
	if (dialog === undefined) {
		throw new Error("no popup is open");
	}
	return dialog;
}

/** Adds a `field` rule with the condition named `condition`, and waits for its value editor. */
async function addRule(field: string, condition: string | RegExp): Promise<HTMLElement> {
	press(screen.getByRole("button", { name: /Add filter/u }));
	press(screen.getByRole("option", { name: field }));
	press(screen.getByRole("option", { name: condition }));
	await waitFor((): void => {
		expect(screen.getAllByRole("dialog").length).toBeGreaterThan(0);
	});
	return newestDialog();
}

describe("filters example edges", (): void => {
	installJsdomUiShims();

	it("dims the playground's bar while it is disabled", (): void => {
		const { container } = render(<Filters12Example />, { wrapper: UiKitTestProviders });

		press(screen.getByRole("button", { name: "Disabled" }));

		expect(container.querySelector(".opacity-60")).not.toBeNull();
	});

	it("sorts the team by its priority and status ladders", (): void => {
		render(<Filters7Example />, { wrapper: UiKitTestProviders });

		for (const column of ["Priority", "Status"]) {
			const header = screen.getAllByRole("columnheader").find((cell: HTMLElement): boolean => cell.textContent.startsWith(column));
			const sort = header?.querySelector<HTMLElement>("button");
			if (header === undefined || sort === null || sort === undefined) {
				throw new Error(`the ${column} column sorts`);
			}
			press(sort);
			expect(header.getAttribute("aria-sort")).toBe("ascending");
		}
	});

	it("commits each channel toggle and each permission as it changes, and clears the permissions", async (): Promise<void> => {
		render(<Filters8Example />, { wrapper: UiKitTestProviders });

		const channels = await addRule("Channel", "has any of");
		press(within(channels).getByRole("button", { name: "iOS" }));
		expect(within(channels).getByRole("button", { name: "iOS" }).getAttribute("aria-pressed")).toBe("true");
		fireEvent.keyDown(channels, { key: "Escape" });

		const permissions = await addRule("Permissions", "has any of");
		press(within(permissions).getByRole("checkbox", { name: "Read" }));
		press(within(permissions).getByRole("button", { name: "Clear" }));
		expect(within(permissions).getByRole("checkbox", { name: "Read" }).getAttribute("aria-checked")).toBe("false");
	});

	it("moves a single spend's one thumb", async (): Promise<void> => {
		render(<Filters6Example />, { wrapper: UiKitTestProviders });

		const editor = await addRule("Monthly spend", "is greater than or equal to");
		const [thumb] = Array.from(editor.querySelectorAll<HTMLInputElement>('[data-slot="slider"] input[type="range"]'));
		if (thumb === undefined) {
			throw new Error("the spend editor has one thumb");
		}
		const before = thumb.value;
		act((): void => {
			fireEvent.keyDown(thumb, { key: "ArrowRight" });
		});

		expect(thumb.value).not.toBe(before);
	});

	it("draws a spend rail empty for a band it cannot place", (): void => {
		const { container } = render(
			<>
				<MiniTrack min={SCORE_MIN} max={SCORE_MIN} from={SCORE_MIN} to={SCORE_MAX} />
				<MiniTrack min={SCORE_MIN} max={SCORE_MAX} from={Number.NaN} to={Number.POSITIVE_INFINITY} />
			</>,
		);

		for (const fill of Array.from(container.querySelectorAll<HTMLElement>(".bg-primary"))) {
			expect(fill.style.left).toBe("0%");
			expect(fill.style.right).toBe("100%");
		}
	});

	it("names a restored view's people once their names arrive", async (): Promise<void> => {
		render(<Filters4Example />, { wrapper: UiKitTestProviders });

		press(screen.getByRole("button", { name: "Restore saved view" }));
		await act(async (): Promise<void> => {
			await new Promise<void>((resolve): void => {
				setTimeout(resolve, NAME_LOOKUP_MS);
			});
		});

		// The assignees' faces, by their initials, once the lookup has answered.
		expect(screen.getByText("ED")).toBeTruthy();
		expect(screen.getByText("BL")).toBeTruthy();
	});
});
