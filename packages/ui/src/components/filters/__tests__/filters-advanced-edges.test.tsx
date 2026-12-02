// @vitest-environment jsdom
// The advanced builder at its edges. A locked panel opens no picker or menu and an empty one drops its hint; a field
// re-pick takes the new field's default condition, or none when it has no conditions, and a pending row always starts
// with none; a collapsed path carries no tooltip and an empty value reads "no value"; a schema with nothing to pick
// adds nothing; a rule on an unknown field is never validated; the panel's keys skip non-cells, stop at its edges,
// and move up and left; a grip outside a panel draws nothing; and a drag drops a row as a move, or with Alt as a copy.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { FiltersHarness, stubFiltersDom } from "@workspace/ui/testing/filters-test-utils";
import { FilterAdvancedRow } from "../filters-advanced";
import { FilterReorderProvider } from "../filters-context";
import { cancelActiveFilterDrags } from "../filters-dnd";
import { createFilterGroup, createFilterQuery, createFilterRule, findFilterRule, isFilterRule } from "../filters-query";
import type { FilterChangeDetails, FilterEmptyStateContext, FilterField, FilterQuery, FilterRule } from "../filters-types";

const LABELS = UI_KIT_LABELS_EN.filters;
const ROW_PX = 20;
const SECOND_ROW_TOP = 30;
const PAST_SECOND = 45;

type OnChange = (query: FilterQuery, details: FilterChangeDetails) => void;
type ChangeSpy = ReturnType<typeof vi.fn<OnChange>>;

const FIELDS: readonly FilterField[] = [
	{ id: "name", label: "Name", type: "text" },
	{ id: "age", label: "Age", type: "number", defaultOperator: "gt" },
	{ id: "bare", label: "Bare", type: "text", operators: [] },
	{ id: "owner", label: "Owner", fields: [{ id: "email", label: "Email", type: "text", validate: (): string => "always wrong" }] },
];

const TWO_RULES: FilterQuery = createFilterQuery([
	createFilterRule({ id: "r1", path: ["name"], operator: "contains", value: "ada" }),
	createFilterRule({ id: "r2", path: ["name"], operator: "contains" }),
]);

beforeEach((): void => {
	stubFiltersDom();
});

afterEach((): void => {
	cancelActiveFilterDrags();
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

interface AdvancedProps {
	readonly query?: FilterQuery;
	readonly fields?: readonly FilterField[];
	readonly readOnly?: boolean;
	readonly reorderable?: boolean;
	readonly maxPathSegments?: number;
	readonly renderEmpty?: (context: FilterEmptyStateContext) => React.ReactNode;
}

function renderAdvanced({ query = TWO_RULES, fields = FIELDS, readOnly = false, reorderable = false, maxPathSegments, renderEmpty }: AdvancedProps = {}): ChangeSpy {
	const onChange = vi.fn<OnChange>();
	render(
		<FiltersHarness
			fields={fields}
			initialQuery={query}
			onChange={onChange}
			readOnly={readOnly}
			variant="advanced"
			advancedMode="inline"
			reorderable={reorderable}
			maxPathSegments={maxPathSegments}
			pathCollapse={maxPathSegments === undefined ? undefined : "start"}
			renderEmpty={renderEmpty}
		/>,
	);
	return onChange;
}

function lastRule(onChange: ChangeSpy, id: string): FilterRule {
	const call = onChange.mock.lastCall;
	if (call === undefined) {
		throw new Error("no change reported");
	}
	const [query] = call;
	const rule = findFilterRule(query, id);
	if (rule === null) {
		throw new Error(`no rule ${id}`);
	}
	return rule;
}

function cells(column: string): HTMLElement[] {
	return Array.from(document.querySelectorAll<HTMLElement>(`[data-filter-cell="${column}"]`));
}

function cellAt(column: string, position: number): HTMLElement {
	const cell = cells(column).at(position);
	if (cell === undefined) {
		throw new Error(`no ${column} cell at ${String(position)}`);
	}
	return cell;
}

function pickField(rowFieldCell: HTMLElement, label: string): void {
	act((): void => {
		fireEvent.click(rowFieldCell);
	});
	act((): void => {
		fireEvent.click(screen.getByRole("option", { name: label }));
	});
}

describe("a locked advanced panel", () => {
	it("opens no field picker or row menu", (): void => {
		renderAdvanced({
			readOnly: true,
			query: createFilterQuery([
				createFilterGroup({ id: "g1", combinator: "and", rules: [createFilterRule({ id: "r1", path: ["name"], operator: "contains", value: "ada" })] }),
			]),
		});

		for (const button of Array.from(document.querySelectorAll<HTMLElement>('[data-slot="filters-advanced"] button'))) {
			act((): void => {
				fireEvent.click(button);
			});
		}

		expect(screen.queryByRole("dialog")).toBeNull();
		expect(screen.queryByRole("menu")).toBeNull();
	});

	it("drops the empty state's hint", (): void => {
		renderAdvanced({ readOnly: true, query: createFilterQuery() });

		expect(screen.getByText(LABELS.builderEmpty)).toBeDefined();
		expect(screen.queryByText(LABELS.builderEmptyHint)).toBeNull();
	});

	it("adds nothing from the empty state's own add action", (): void => {
		const onChange = renderAdvanced({
			readOnly: true,
			query: createFilterQuery(),
			renderEmpty: (context: FilterEmptyStateContext): React.ReactNode => (
				<button type="button" onClick={context.addFilter}>
					Start
				</button>
			),
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Start" }));
		});

		expect(onChange).not.toHaveBeenCalled();
	});
});

describe("re-picking a row's field", () => {
	it("takes the new field's default condition", (): void => {
		const onChange = renderAdvanced();
		pickField(cellAt("field", 0), "Age");

		expect(lastRule(onChange, "r1").operator).toBe("gt");
	});

	it("leaves the condition empty for a field with no conditions", (): void => {
		const onChange = renderAdvanced();
		pickField(cellAt("field", 0), "Bare");

		expect(lastRule(onChange, "r1").operator).toBe("");
	});

	it("starts a pending row with no condition, whatever the field's default", (): void => {
		const onChange = renderAdvanced();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: LABELS.addCondition }));
		});
		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: "Age" }));
		});

		const call = onChange.mock.lastCall;
		if (call === undefined) {
			throw new Error("no change reported");
		}
		const [query] = call;
		const added = query.rules.at(-1);
		expect(added !== undefined && isFilterRule(added) ? added.operator : null).toBe("");
	});

	it("closes the picker on Escape without a change", (): void => {
		const onChange = renderAdvanced();
		act((): void => {
			fireEvent.click(cellAt("field", 0));
		});
		act((): void => {
			fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
		});

		expect(screen.queryByRole("combobox")).toBeNull();
		expect(onChange).not.toHaveBeenCalled();
	});
});

describe("how an advanced row reads", () => {
	it("gives a collapsed path no tooltip, and an empty value the no-value name", (): void => {
		renderAdvanced({ maxPathSegments: 1, query: createFilterQuery([createFilterRule({ id: "r1", path: ["owner", "email"], operator: "contains" })]) });

		expect(cellAt("field", 0).getAttribute("title")).toBeNull();
		expect(cellAt("value", 0).getAttribute("aria-label")).toContain(LABELS.noValue);
	});

	it("adds nothing when the schema has no field to pick", (): void => {
		const onChange = renderAdvanced({
			fields: [{ id: "off", label: "Off", type: "text", disabled: true }],
			query: createFilterQuery(),
			renderEmpty: (context: FilterEmptyStateContext): React.ReactNode => (
				<button type="button" onClick={context.addFilter}>
					Start
				</button>
			),
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Start" }));
		});

		expect(onChange).not.toHaveBeenCalled();
	});

	it("never validates a rule on a field the schema does not hold, nor one whose condition the field does not offer", (): void => {
		renderAdvanced({
			query: createFilterQuery([
				createFilterRule({ id: "r1", path: ["ghost"], operator: "contains", value: "x" }),
				createFilterRule({ id: "r2", path: ["owner", "email"], operator: "bogus", value: "x" }),
			]),
		});

		expect(screen.queryByText("always wrong")).toBeNull();
	});

	it("draws no grip for a row outside a panel's drag layer", (): void => {
		const rule = createFilterRule({ id: "r1", path: ["name"], operator: "contains", value: "ada" });
		render(
			<FiltersHarness fields={FIELDS} initialQuery={createFilterQuery([rule, createFilterRule({ id: "r2", path: ["name"], operator: "contains" })])}>
				<FilterReorderProvider value>
					<FilterAdvancedRow rule={rule} position={{ index: 0, parentId: "root", combinator: "and", depth: 1 }} />
				</FilterReorderProvider>
			</FiltersHarness>,
		);

		expect(screen.queryByRole("button", { name: `${LABELS.reorder}, Name` })).toBeNull();
	});
});

describe("the advanced panel's keys", () => {
	it("leaves a key on a non-cell or an icon alone", (): void => {
		renderAdvanced();
		const add = screen.getByRole("button", { name: LABELS.addCondition });
		add.focus();
		act((): void => {
			fireEvent.keyDown(add, { key: "ArrowDown" });
		});
		const icon = add.querySelector("svg");
		if (icon === null) {
			throw new Error("no icon");
		}
		act((): void => {
			fireEvent.keyDown(icon, { key: "ArrowDown" });
		});

		expect(document.activeElement).toBe(add);
	});

	it("moves up and left, ignores other keys, and stops at the panel's edges", (): void => {
		renderAdvanced();
		const lower = cellAt("field", 1);
		lower.focus();
		act((): void => {
			fireEvent.keyDown(lower, { key: "ArrowUp" });
		});
		expect(document.activeElement).toBe(cellAt("field", 0));

		const lastValue = cellAt("value", 1);
		lastValue.focus();
		act((): void => {
			fireEvent.keyDown(lastValue, { key: "ArrowDown" });
		});
		expect(document.activeElement).toBe(lastValue);
		act((): void => {
			fireEvent.keyDown(lastValue, { key: "x" });
		});
		expect(document.activeElement).toBe(lastValue);
		act((): void => {
			fireEvent.keyDown(lastValue, { key: "ArrowLeft" });
		});
		expect(document.activeElement).toBe(cellAt("operator", 1));

		const firstCell = cellAt("field", 0).closest('[data-slot="filter-row"]')?.querySelector<HTMLElement>("[data-filter-cell]");
		if (firstCell === null || firstCell === undefined) {
			throw new Error("no first cell");
		}
		firstCell.focus();
		act((): void => {
			fireEvent.keyDown(firstCell, { key: "ArrowLeft" });
		});
		expect(document.activeElement).toBe(firstCell);
	});
});

describe("dragging an advanced row", () => {
	function layOut(): HTMLElement {
		const [rowA, rowB] = Array.from(document.querySelectorAll<HTMLElement>('[data-slot="filter-row"]'));
		if (rowA === undefined || rowB === undefined) {
			throw new Error("rows missing");
		}
		vi.spyOn(rowA, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 200, height: ROW_PX }));
		vi.spyOn(rowB, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: SECOND_ROW_TOP, width: 200, height: ROW_PX }));
		const [grip] = screen.getAllByRole("button", { name: `${LABELS.reorder}, Name` });
		if (grip === undefined) {
			throw new Error("no grip");
		}
		return grip;
	}

	function dragPastSecond(grip: HTMLElement, altKey: boolean): void {
		act((): void => {
			fireEvent.pointerDown(grip, { pointerId: 1, button: 0, clientX: 10, clientY: 10, pointerType: "mouse" });
			window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 10, clientY: PAST_SECOND, altKey }));
		});
		act((): void => {
			window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: 10, clientY: PAST_SECOND, altKey }));
		});
	}

	it("moves a row below its neighbour", (): void => {
		const onChange = renderAdvanced({ reorderable: true });
		dragPastSecond(layOut(), false);

		const call = onChange.mock.lastCall;
		expect(call?.at(1)).toEqual(expect.objectContaining({ reason: "reorder" }));
	});

	it("copies a row with Alt held", (): void => {
		const onChange = renderAdvanced({ reorderable: true });
		dragPastSecond(layOut(), true);

		const call = onChange.mock.lastCall;
		expect(call?.at(1)).toEqual(expect.objectContaining({ reason: "duplicate" }));
	});
});
