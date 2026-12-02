// @vitest-environment jsdom
// The bar's write boundary, through the actions a custom part uses. A change that changes nothing (an unknown id, a
// move off the end) is never reported; a change the consumer vetoes in onBeforeQueryChange never lands; a locked
// bar (read only, or disabled) writes nothing at all; and the changes that do land are reported with their reason.
import { act, cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FiltersHarness } from "@workspace/ui/testing/filters-test-utils";
import { useFilterActions, type FilterActionsContextValue } from "../filters-context";
import { createFilterGroup, createFilterQuery, createFilterRule } from "../filters-query";
import type { FilterChangeDetails, FilterQuery } from "../filters-types";

/** Two rules at the root and a group holding a third. */
const QUERY: FilterQuery = createFilterQuery([
	createFilterRule({ id: "r1", path: ["name"], operator: "contains", value: "ada" }),
	createFilterRule({ id: "r2", path: ["age"], operator: "gt", value: 30 }),
	createFilterGroup({ id: "g1", combinator: "and", rules: [createFilterRule({ id: "r3", path: ["active"], operator: "is", value: true })] }),
]);

type OnChange = (query: FilterQuery, details: FilterChangeDetails) => void;
type OnBefore = (query: FilterQuery, details: FilterChangeDetails) => boolean;

afterEach((): void => {
	cleanup();
});

/** Renders the bar with a part that hands its actions out. */
function renderActions(props: {
	readonly onChange: OnChange;
	readonly onBeforeQueryChange?: OnBefore;
	readonly readOnly?: boolean;
	readonly disabled?: boolean;
}): () => FilterActionsContextValue {
	const holder: { current: FilterActionsContextValue | null } = { current: null };
	function Grab(): null {
		holder.current = useFilterActions();
		return null;
	}
	render(
		<FiltersHarness initialQuery={QUERY} {...props}>
			<Grab />
		</FiltersHarness>,
	);
	return (): FilterActionsContextValue => {
		if (holder.current === null) {
			throw new Error("no filter actions");
		}
		return holder.current;
	};
}

/** Every structural action, each aimed so it would change the query. */
function runEveryAction(actions: () => FilterActionsContextValue): void {
	act((): void => {
		actions().addRule(createFilterRule({ id: "r9", path: ["name"], operator: "contains", value: "x" }));
	});
	act((): void => {
		actions().addGroup();
	});
	act((): void => {
		actions().updateRule("r1", { value: "grace" });
		actions().updateRule("r1", { operator: "is" });
	});
	act((): void => {
		actions().negateRule("r2");
		actions().duplicateNode("r2");
		actions().moveNode("r1", 1);
		actions().moveNodeTo("r1", "g1", 0);
		actions().copyNodeTo("r2", "g1", 0);
		actions().setCombinator("g1", "or");
		actions().toggleCombinator("g1");
		actions().wrapNodeInGroup("r2");
		actions().unwrapGroup("g1");
		actions().removeNode("r2");
		actions().clearQuery();
	});
}

describe("filter actions at the write boundary", () => {
	it("reports nothing for a change that changes nothing", () => {
		const onChange = vi.fn<OnChange>();
		const actions = renderActions({ onChange });

		act((): void => {
			actions().removeNode("nope");
			actions().duplicateNode("nope");
			actions().negateRule("nope");
			actions().updateRule("nope", { value: "x" });
			actions().moveNode("r1", -5);
			actions().moveNodeTo("nope", "g1", 0);
			actions().copyNodeTo("nope", "g1", 0);
			actions().wrapNodeInGroup("nope");
			actions().unwrapGroup("nope");
			actions().setCombinator("g1", "and");
		});

		expect(onChange).not.toHaveBeenCalled();
	});

	it("lands nothing the consumer vetoes", () => {
		const onChange = vi.fn<OnChange>();
		const onBeforeQueryChange = vi.fn<OnBefore>((): boolean => false);
		const actions = renderActions({ onChange, onBeforeQueryChange });

		runEveryAction(actions);

		expect(onBeforeQueryChange).toHaveBeenCalled();
		expect(onChange).not.toHaveBeenCalled();
	});

	it("writes nothing while read only or disabled", () => {
		const readOnlyChange = vi.fn<OnChange>();
		runEveryAction(renderActions({ onChange: readOnlyChange, readOnly: true }));
		expect(readOnlyChange).not.toHaveBeenCalled();
		cleanup();

		const disabledChange = vi.fn<OnChange>();
		runEveryAction(renderActions({ onChange: disabledChange, disabled: true }));
		expect(disabledChange).not.toHaveBeenCalled();
	});

	it("reports each change that lands with its reason", () => {
		const onChange = vi.fn<OnChange>();
		runEveryAction(renderActions({ onChange }));

		const reasons = [...new Set(onChange.mock.calls.map(([, details]): string => details.reason))];
		expect(reasons).toEqual(expect.arrayContaining(["add", "update", "negate", "duplicate", "reorder", "combinator", "remove", "clear"]));
	});
});
