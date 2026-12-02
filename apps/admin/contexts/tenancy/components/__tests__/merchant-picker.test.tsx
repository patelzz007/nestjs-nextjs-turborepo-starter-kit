// @vitest-environment jsdom
// The merchant picker: each match labelled with its KYB state, and nothing offered while the first search loads.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { MerchantPicker } from "../merchant-picker";

interface MerchantRow {
	readonly id: string;
	readonly businessName: string;
	readonly kybStatus: "PENDING" | "APPROVED" | "REJECTED";
}

/** The merchants the search answers with, or undefined while it is still loading. */
let answered: readonly MerchantRow[] | undefined;

function listTenants(): object {
	return { data: answered === undefined ? undefined : { data: answered }, isFetching: answered === undefined, isError: false };
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({ useAuth: (): object => ({ api: { rewardsAdmin: { listTenants: { useQuery: listTenants } } } }) }));

function openPicker(): void {
	render(<MerchantPicker id="merchant" value="" onChange={vi.fn()} selectedName={undefined} />, { wrapper: UiKitTestProviders });
	act((): void => {
		fireEvent.keyDown(screen.getByPlaceholderText("Search merchants…"), { key: "ArrowDown" });
	});
}

beforeEach((): void => {
	answered = [{ id: "0193f2c4-0000-7000-8000-00000000a0a1", businessName: "Sunrise Cafe", kybStatus: "APPROVED" }];
});

afterEach((): void => {
	cleanup();
});

describe("MerchantPicker", () => {
	installJsdomUiShims();

	it("labels each match with its KYB state", () => {
		openPicker();

		expect(screen.getByRole("option", { name: "Sunrise Cafe (Approved)" })).toBeTruthy();
	});

	it("offers nothing while the first search loads", () => {
		answered = undefined;
		openPicker();

		expect(screen.queryByRole("option")).toBeNull();
	});
});
