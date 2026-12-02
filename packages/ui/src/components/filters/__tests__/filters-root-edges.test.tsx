// @vitest-environment jsdom
// The filters root at its edges, through the actions a custom part uses. A consumer's editor registry merges over the
// defaults; an empty announcement is never spoken; removing a group, moving a group and moving a rule out of a group
// each announce what happened; negating a rule with no condition yet keeps its empty condition; an amend draft
// commits back onto its rule (with or without a condition), refuses an unknown id, and never opens on a locked bar;
// a production build skips the schema warnings; and the chip row ignores keys on a replacement chip that names no rule.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { FILTER_FIXTURE_FIELDS, FiltersHarness, stubFiltersDom } from "@workspace/ui/testing/filters-test-utils";
import { FiltersRow } from "../filters";
import { useFilterActions, type FilterActionsContextValue } from "../filters-context";
import { createFilterGroup, createFilterQuery, createFilterRule, findFilterRule } from "../filters-query";
import type { FilterChangeDetails, FilterField, FilterQuery, FilterRule } from "../filters-types";

const LABELS = UI_KIT_LABELS_EN.filters;

/** A rule at the root, an "all" group holding a second rule, and a rule with no condition picked yet. */
const QUERY: FilterQuery = createFilterQuery([
	createFilterRule({ id: "r1", path: ["name"], operator: "contains", value: "ada" }),
	createFilterGroup({ id: "g1", combinator: "and", rules: [createFilterRule({ id: "r3", path: ["active"], operator: "is", value: true })] }),
	createFilterRule({ id: "r4", path: ["age"], operator: "" }),
]);

type OnChange = (query: FilterQuery, details: FilterChangeDetails) => void;
type ChangeSpy = ReturnType<typeof vi.fn<OnChange>>;

interface RootProps {
	readonly readOnly?: boolean;
	readonly fields?: readonly FilterField[];
}

interface Rendered {
	readonly actions: () => FilterActionsContextValue;
	readonly onChange: ChangeSpy;
}

beforeEach((): void => {
	stubFiltersDom();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

function MarkerEditor(): React.JSX.Element {
	return <span data-testid="marker-editor" />;
}

const MARKER_EDITORS = { text: MarkerEditor };

/** Renders the chip row (it owns the live region) and, beside it, a part that hands the actions out. */
function renderRoot({ readOnly = false, fields = FILTER_FIXTURE_FIELDS }: RootProps = {}): Rendered {
	const actionsRef: { current: FilterActionsContextValue | null } = { current: null };
	const onChange = vi.fn<OnChange>();
	function Grab(): null {
		const actions = useFilterActions();
		React.useEffect((): void => {
			actionsRef.current = actions;
		});
		return null;
	}
	render(
		<FiltersHarness fields={fields} initialQuery={QUERY} onChange={onChange} editors={MARKER_EDITORS} readOnly={readOnly}>
			<FiltersRow />
			<Grab />
		</FiltersHarness>,
	);
	return {
		onChange,
		actions: (): FilterActionsContextValue => {
			if (actionsRef.current === null) {
				throw new Error("no filter actions");
			}
			return actionsRef.current;
		},
	};
}

function spoken(): string {
	return screen.getByRole("status").textContent;
}

function lastQuery(onChange: ChangeSpy): FilterQuery {
	const call = onChange.mock.lastCall;
	if (call === undefined) {
		throw new Error("no change reported");
	}
	const [query] = call;
	return query;
}

function ruleIn(query: FilterQuery, id: string): FilterRule {
	const rule = findFilterRule(query, id);
	if (rule === null) {
		throw new Error(`no rule ${id}`);
	}
	return rule;
}

describe("the root's registry and announcements", () => {
	it("draws the small bar with the small control ladder", (): void => {
		render(<FiltersHarness initialQuery={QUERY} size="sm" />);

		expect(document.querySelector("[data-slot=filters]")).not.toBeNull();
		expect(screen.getAllByRole("button").length).toBeGreaterThan(0);
	});

	it("merges a consumer's editors over the defaults", (): void => {
		const { actions } = renderRoot();

		expect(actions().editors.text).toBe(MarkerEditor);
		expect(actions().editors.number).toBeDefined();
	});

	it("speaks a non-empty message and stays silent on an empty one", (): void => {
		const { actions } = renderRoot();
		act((): void => {
			actions().announce("Saved");
		});
		act((): void => {
			actions().announce("");
		});

		expect(spoken()).toBe("Saved");
	});

	it("announces a removed group", (): void => {
		const { actions } = renderRoot();
		act((): void => {
			actions().removeNode("g1");
		});

		expect(spoken()).toBe(LABELS.groupAnnouncement(false));
	});

	it("announces a group moved within its parent by its headline", (): void => {
		const { actions } = renderRoot();
		act((): void => {
			actions().moveNode("g1", -1);
		});

		expect(spoken()).toBe(LABELS.reorderAnnouncement(LABELS.groupAll, 1, 3));
	});

	it("announces a rule moved out of a group to the top level", (): void => {
		const { actions } = renderRoot();
		act((): void => {
			actions().moveNodeTo("r3", QUERY.id, 0);
		});

		expect(spoken()).toBe(LABELS.moveAnnouncement("Active", LABELS.filtersLabel, 1, 4));
	});
});

describe("negating and amending through the root", () => {
	it("negates a rule with no condition yet and keeps its empty condition", (): void => {
		const { actions, onChange } = renderRoot();
		act((): void => {
			actions().negateRule("r4");
		});

		const rule = ruleIn(lastQuery(onChange), "r4");
		expect(rule.operator).toBe("");
		expect(rule.negated).toBe(true);
	});

	it("commits an amend draft back onto its rule", (): void => {
		const { actions, onChange } = renderRoot();
		act((): void => {
			actions().openAmend("r1", "value");
		});
		expect(actions().getDraft()?.ruleId).toBe("r1");
		act((): void => {
			actions().dispatchDraft({ type: "commit", value: "grace" });
		});

		const rule = ruleIn(lastQuery(onChange), "r1");
		expect(rule.operator).toBe("contains");
		expect(rule.value).toBe("grace");
		expect(actions().getDraft()).toBeNull();
	});

	it("re-points an amended rule at a new field with no default condition", (): void => {
		const { actions, onChange } = renderRoot();
		act((): void => {
			actions().openAmend("r1", "field");
		});
		act((): void => {
			actions().dispatchDraft({ type: "selectField", path: ["age"], defaultOperator: null });
		});

		const rule = ruleIn(lastQuery(onChange), "r1");
		expect(rule.path).toEqual(["age"]);
		expect(rule.operator).toBe("");
	});

	it("opens no draft for an id the query does not hold, and closes an open one", (): void => {
		const { actions } = renderRoot();
		act((): void => {
			actions().openAmend("ghost", "field");
		});
		expect(actions().getDraft()).toBeNull();

		act((): void => {
			actions().openCreate();
		});
		expect(actions().getDraft()).not.toBeNull();
		act((): void => {
			actions().closeDraft();
		});
		expect(actions().getDraft()).toBeNull();
	});

	it("opens no draft on a locked bar", (): void => {
		const { actions } = renderRoot({ readOnly: true });
		act((): void => {
			actions().dispatchDraft({ type: "openCreate" });
		});

		expect(actions().getDraft()).toBeNull();
	});
});

describe("the schema check in production", () => {
	it("skips the duplicate-field warning", (): void => {
		vi.stubEnv("NODE_ENV", "production");
		const warn = vi.spyOn(console, "warn").mockImplementation((): void => {
			return;
		});
		const duplicated: readonly FilterField[] = [
			{ id: "prod-only", label: "One", type: "text" },
			{ id: "prod-only", label: "Two", type: "text" },
		];
		renderRoot({ fields: duplicated });

		expect(warn).not.toHaveBeenCalled();
	});
});

describe("the chip row with replacement chips", () => {
	function renderCustom(ruleId: string | undefined): HTMLElement {
		function renderChip(rule: FilterRule): React.ReactNode {
			return (
				<button type="button" data-slot="filter-chip" data-rule-id={ruleId}>
					{rule.id}
				</button>
			);
		}
		render(<FiltersHarness initialQuery={QUERY} renderChip={renderChip} />);
		const [first] = screen.getAllByText("r1");
		if (first === undefined) {
			throw new Error("no custom chip");
		}
		first.focus();
		return first;
	}

	it("ignores the row's keys on a chip that carries no rule id", (): void => {
		const chip = renderCustom(undefined);
		act((): void => {
			fireEvent.keyDown(chip, { key: "End" });
		});

		expect(document.activeElement).toBe(chip);
	});

	it("opens nothing from Enter on a chip whose rule id the query does not hold", (): void => {
		const chip = renderCustom("ghost");
		act((): void => {
			fireEvent.keyDown(chip, { key: "Enter" });
		});

		expect(screen.queryByRole("dialog")).toBeNull();
		expect(screen.queryByRole("listbox")).toBeNull();
	});
});
