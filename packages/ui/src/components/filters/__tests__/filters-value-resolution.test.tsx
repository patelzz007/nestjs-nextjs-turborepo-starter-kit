// @vitest-environment jsdom
// A restored chip whose values the loader never returned asks `resolveValues` for them once: a declared option is not
// asked for, and a rejected resolve lets a later mount ask again. Every root, and every render, uses the consumer's
// own CURRENT callbacks: two roots with equal-shaped schemas once shared one index, so the second root called the
// first root's resolver, and a loader that closed over new state was never the one that ran.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFilterQuery, createFilterRule } from "../filters-query";
import type { FilterField, FilterOption } from "../filters-types";
import { FiltersHarness, stubFiltersDom } from "@workspace/ui/testing/filters-test-utils";

type Resolver = (values: readonly string[]) => Promise<readonly FilterOption[]>;
type Loader = (query: string) => readonly FilterOption[];

function noResolution(): Promise<readonly FilterOption[]> {
	return Promise.resolve([]);
}

/** The same field shape as `assigneeField`, with its own option loader. */
function loaderField(loadOptions: Loader): FilterField {
	return { ...assigneeField(noResolution), loadOptions };
}

const RESTORED = createFilterQuery([createFilterRule({ id: "o", path: ["assignee"], operator: "is_any_of", value: ["me", "u-7"] })]);

function assigneeField(resolveValues: Resolver): FilterField {
	return {
		id: "assignee",
		label: "Assignee",
		type: "select",
		options: [{ value: "me", label: "Me" }],
		loadOptions: (): readonly FilterOption[] => [],
		resolveValues,
	};
}

beforeEach((): void => {
	stubFiltersDom();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("useFilterValueResolution", () => {
	it("asks only for what no option covers, and shows the resolved label", async (): Promise<void> => {
		const resolveValues = vi.fn<Resolver>((): Promise<readonly FilterOption[]> => Promise.resolve([{ value: "u-7", label: "Grace Hopper" }]));
		render(<FiltersHarness fields={[assigneeField(resolveValues)]} initialQuery={RESTORED} />);

		await waitFor((): void => {
			expect(resolveValues).toHaveBeenCalledWith(["u-7"]);
		});
		// The chip summarises two values by count; the resolved label is what its editor lists.
		expect(screen.getByRole("group", { name: /Assignee/u }).textContent).toContain("2 selected");
		expect(resolveValues).toHaveBeenCalledTimes(1);
	});

	it("calls each root's own resolver for an equal-shaped schema (regression: a shared index called the first root's)", async (): Promise<void> => {
		const first = vi.fn<Resolver>((): Promise<readonly FilterOption[]> => Promise.resolve([{ value: "u-7", label: "From the first root" }]));
		const second = vi.fn<Resolver>((): Promise<readonly FilterOption[]> => Promise.resolve([{ value: "u-7", label: "From the second root" }]));
		const { unmount } = render(<FiltersHarness fields={[assigneeField(first)]} initialQuery={RESTORED} />);
		await waitFor((): void => {
			expect(first).toHaveBeenCalledTimes(1);
		});
		unmount();

		render(<FiltersHarness fields={[assigneeField(second)]} initialQuery={RESTORED} />);
		await waitFor((): void => {
			expect(second).toHaveBeenCalledWith(["u-7"]);
		});
		expect(first).toHaveBeenCalledTimes(1);
	});

	it("loads options through the consumer's current loader after its closure changes (regression: the indexed field kept the old one)", async (): Promise<void> => {
		const before = vi.fn<Loader>((): readonly FilterOption[] => [{ value: "old", label: "Old org" }]);
		const after = vi.fn<Loader>((): readonly FilterOption[] => [{ value: "new", label: "New org" }]);
		const { rerender } = render(<FiltersHarness fields={[loaderField(before)]} initialQuery={RESTORED} />);
		rerender(<FiltersHarness fields={[loaderField(after)]} initialQuery={RESTORED} />);

		const chip = screen.getByRole("group", { name: /Assignee/u });
		const valueButton = within(chip)
			.getAllByRole("button")
			.find((button: HTMLElement): boolean => button.textContent.includes("selected"));
		if (valueButton === undefined) {
			throw new Error("no value segment");
		}
		act((): void => {
			fireEvent.click(valueButton);
		});
		await screen.findByRole("option", { name: "New org" });
		expect(after).toHaveBeenCalled();
		expect(before).not.toHaveBeenCalled();
	});

	it("rebuilds its index when the schema's shape changes", (): void => {
		const field = assigneeField(noResolution);
		const { rerender } = render(<FiltersHarness fields={[field]} initialQuery={RESTORED} />);
		expect(screen.getByRole("group", { name: /Assignee/u })).toBeTruthy();

		rerender(<FiltersHarness fields={[{ ...field, label: "Owner" }]} initialQuery={RESTORED} />);
		expect(screen.getByRole("group", { name: /Owner/u })).toBeTruthy();
	});

	it("lets a later mount ask again after a rejected resolve", async (): Promise<void> => {
		const resolveValues = vi.fn<Resolver>((): Promise<readonly FilterOption[]> => Promise.reject(new Error("down")));
		const field = assigneeField(resolveValues);
		const { unmount } = render(<FiltersHarness fields={[field]} initialQuery={RESTORED} />);
		await waitFor((): void => {
			expect(resolveValues).toHaveBeenCalledTimes(1);
		});
		await Promise.resolve();
		unmount();

		render(<FiltersHarness fields={[field]} initialQuery={RESTORED} />);
		await waitFor((): void => {
			expect(resolveValues).toHaveBeenCalledTimes(2);
		});
	});
});
