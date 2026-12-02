// @vitest-environment jsdom
// The chip at its edges. On a read-only bar no press opens the condition, value or rule menu, and even a request
// through the focus store leaves the value closed; a single chosen option shows its icon beside its label; the rule
// menu moves a rule into a group; and a node the query does not hold has nowhere to move.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { FiltersHarness, stubFiltersDom } from "@workspace/ui/testing/filters-test-utils";
import { FilterChip, filterMoveDestinations, FilterValuePopover, useFilterRuleDisplay } from "../filters-chip";
import { useFilterFocusStore } from "../filters-context";
import { createFilterGroup, createFilterQuery, createFilterRule } from "../filters-query";
import type { FilterChangeDetails, FilterField, FilterOperator, FilterQuery, FilterRule } from "../filters-types";

type OnChange = (query: FilterQuery, details: FilterChangeDetails) => void;

const ICON_FIELDS: readonly FilterField[] = [
	{
		id: "status",
		label: "Status",
		type: "select",
		options: [
			{ value: "open", label: "Open", icon: <span data-testid="open-icon" /> },
			{ value: "closed", label: "Closed" },
		],
	},
	{ id: "name", label: "Name", type: "text" },
];

const CONTAINS: FilterOperator = { value: "contains", label: "contains" };

const RANGE_FIELDS: readonly FilterField[] = [{ id: "age", label: "Age", type: "number" }];

const R1 = createFilterRule({ id: "r1", path: ["name"], operator: "contains", value: "ada" });
const ONE_RULE: FilterQuery = createFilterQuery([R1]);

const RULE_AND_GROUP: FilterQuery = createFilterQuery([
	createFilterRule({ id: "r1", path: ["name"], operator: "contains", value: "ada" }),
	createFilterGroup({ id: "g1", combinator: "and", rules: [createFilterRule({ id: "r2", path: ["name"], operator: "contains", value: "bo" })] }),
]);

const MOVE_LABELS = { moveToTopLevel: "Move to top level", moveToGroup: (position: number): string => `Move to group ${String(position)}` };

beforeEach((): void => {
	stubFiltersDom();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function chip(): HTMLElement {
	const found = document.querySelector<HTMLElement>("[data-slot=filter-chip]");
	if (found === null) {
		throw new Error("no chip");
	}
	return found;
}

/** Asks the focus store to open r1's value, as a custom part would, once the chip is on screen. */
function OpenValueRequest(): React.JSX.Element {
	const store = useFilterFocusStore();
	const request = React.useCallback((): void => {
		store.set({ id: "r1", segment: "value", autoOpen: true });
	}, [store]);
	return (
		<button type="button" onClick={request}>
			Ask to edit
		</button>
	);
}

describe("FilterChip on a read-only bar", () => {
	it("opens nothing from a press on any of its parts", (): void => {
		render(<FiltersHarness fields={ICON_FIELDS} initialQuery={ONE_RULE} readOnly />);

		for (const button of chip().querySelectorAll<HTMLElement>("button")) {
			act((): void => {
				fireEvent.click(button);
			});
		}

		expect(screen.queryByRole("dialog")).toBeNull();
		expect(screen.queryByRole("menu")).toBeNull();
	});

	it("keeps the value closed when the focus store asks for it", (): void => {
		// Children replace the bar's own chrome, so the chip is drawn here beside the requesting part.
		render(
			<FiltersHarness fields={ICON_FIELDS} initialQuery={ONE_RULE} readOnly>
				<FilterChip rule={R1} index={0} />
				<OpenValueRequest />
			</FiltersHarness>,
		);
		expect(document.querySelector("[data-slot=filter-chip]")).not.toBeNull();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Ask to edit" }));
		});

		expect(screen.queryByRole("dialog")).toBeNull();
	});
});

describe("FilterChip display and menu", () => {
	it("shows a single chosen option's icon beside its label", (): void => {
		const query = createFilterQuery([createFilterRule({ id: "r1", path: ["status"], operator: "is", value: "open" })]);
		render(<FiltersHarness fields={ICON_FIELDS} initialQuery={query} />);

		expect(screen.getByTestId("open-icon")).toBeDefined();
	});

	it("moves a rule into a group from its menu", (): void => {
		const onChange = vi.fn<OnChange>();
		render(<FiltersHarness fields={ICON_FIELDS} initialQuery={RULE_AND_GROUP} onChange={onChange} variant="advanced" advancedMode="inline" reorderable />);
		const [menuButton] = screen.getAllByRole("button", { name: "Name filter options" });
		if (menuButton === undefined) {
			throw new Error("no menu button");
		}
		act((): void => {
			fireEvent.click(menuButton);
		});
		act((): void => {
			fireEvent.click(screen.getByRole("menuitem", { name: /group 1/u }));
		});

		expect(onChange).toHaveBeenCalled();
	});

	it("closes the condition menu without a change when its current condition is pressed again", (): void => {
		const onChange = vi.fn<OnChange>();
		render(<FiltersHarness fields={ICON_FIELDS} initialQuery={ONE_RULE} onChange={onChange} />);
		const condition = [...chip().querySelectorAll<HTMLElement>("button")].find((button: HTMLElement): boolean => button.textContent === "contains");
		if (condition === undefined) {
			throw new Error("no condition segment");
		}
		act((): void => {
			fireEvent.click(condition);
		});
		const current = screen.getAllByRole("option").find((option: HTMLElement): boolean => option.getAttribute("aria-checked") === "true");
		if (current === undefined) {
			throw new Error("no current condition");
		}

		act((): void => {
			fireEvent.click(current);
		});

		expect(onChange).not.toHaveBeenCalled();
	});

	it("offers no destination for a node the query does not hold", (): void => {
		expect(filterMoveDestinations(RULE_AND_GROUP, "missing", MOVE_LABELS)).toEqual([]);
	});

	it("reads an open-ended range with its missing bound left blank", (): void => {
		const query = createFilterQuery([createFilterRule({ id: "r1", path: ["age"], operator: "between", value: [null, 5] })]);
		render(<FiltersHarness fields={RANGE_FIELDS} initialQuery={query} />);

		expect(chip().textContent).toContain("5");
	});

	it("names a condition the field does not offer by its stored value, and an empty one as unchosen", (): void => {
		const seen: string[] = [];
		function Probe({ rule, operator }: { readonly rule: FilterRule; readonly operator?: FilterOperator }): null {
			seen.push(useFilterRuleDisplay(rule, ICON_FIELDS.at(-1), operator).operatorLabel);
			return null;
		}
		const bogus = createFilterRule({ id: "r1", path: ["name"], operator: "bogus" });
		const empty = createFilterRule({ id: "r2", path: ["name"], operator: "" });
		const negated = createFilterRule({ id: "r3", path: ["name"], operator: "contains", negated: true });
		render(
			<FiltersHarness fields={ICON_FIELDS}>
				<Probe rule={bogus} />
				<Probe rule={empty} />
				<Probe rule={negated} operator={CONTAINS} />
			</FiltersHarness>,
		);

		expect(seen).toContain("bogus");
		expect(seen).toContain(UI_KIT_LABELS_EN.filters.selectCondition);
		expect(seen).toContain(UI_KIT_LABELS_EN.filters.negated("contains"));
	});

	it("keeps the value popover shut, with nothing inside, while the rule has no known condition", (): void => {
		const rule = createFilterRule({ id: "r1", path: ["name"], operator: "bogus" });
		const field = ICON_FIELDS.at(-1);
		if (field === undefined) {
			throw new Error("no field");
		}
		render(
			<FiltersHarness fields={ICON_FIELDS} initialQuery={createFilterQuery([rule])}>
				<FilterValuePopover rule={rule} field={field} operator={undefined} trigger={<button type="button">Value</button>} />
			</FiltersHarness>,
		);
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Value" }));
		});

		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("closes the condition menu on Escape without picking", (): void => {
		const onChange = vi.fn<OnChange>();
		render(<FiltersHarness fields={ICON_FIELDS} initialQuery={ONE_RULE} onChange={onChange} />);
		const condition = [...chip().querySelectorAll<HTMLElement>("button")].find((button: HTMLElement): boolean => button.textContent === "contains");
		if (condition === undefined) {
			throw new Error("no condition segment");
		}
		act((): void => {
			fireEvent.click(condition);
		});
		const [option] = screen.getAllByRole("option");
		if (option === undefined) {
			throw new Error("no condition options");
		}
		act((): void => {
			fireEvent.keyDown(option, { key: "Escape" });
		});

		expect(screen.queryByRole("option")).toBeNull();
		expect(onChange).not.toHaveBeenCalled();
	});
});
