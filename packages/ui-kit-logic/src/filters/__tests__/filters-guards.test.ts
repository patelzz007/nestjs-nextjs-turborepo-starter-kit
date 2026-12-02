// The filters' exhaustiveness guards against values the types rule out (state restored from an older URL or
// storage without parsing), and the few edges no other test reaches.
import { formatMessage } from "@workspace/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { applyFilterRelative, formatFilterDate } from "../filters-date";
import { createFilterDraft, filterDraftReducer, type FilterDraftAction } from "../filters-draft";
import { filterIssueLabel } from "../filters-i18n";
import { buildFilterLabels, FILTER_MESSAGES_EN } from "../filters-messages";
import type { FilterIssueReason, FilterOperator, FilterRelativeDate } from "../filters-model";
import { coerceFilterValue, negateFilterOperator } from "../filters-operators";
import { collectFilterIssues, createFilterGroup, createFilterQuery, createFilterRule, moveFilterNodeTo } from "../filters-query";

const NOW = new Date(2026, 2, 16, 12, 0, 0);
const DEFAULT_FILTER_LABELS = buildFilterLabels(FILTER_MESSAGES_EN, (message, values): string => formatMessage("en", message, values));

describe("values the filter types rule out", () => {
	it("are refused by each guard", () => {
		expect(() => applyFilterRelative(z.custom<FilterRelativeDate>(() => true).parse({ unit: "decade", offset: 1 }), NOW)).toThrow("Unhandled relative date unit");
		expect(() => filterDraftReducer(createFilterDraft(), z.custom<FilterDraftAction>(() => true).parse({ type: "teleport" }))).toThrow("Unhandled filter draft action");
		expect(() => filterIssueLabel(z.custom<FilterIssueReason>(() => true).parse("haunted"), DEFAULT_FILTER_LABELS)).toThrow("Unhandled filter issue reason");
		const odd = z.custom<FilterOperator>(() => true).parse({ value: "odd", label: "Odd", arity: "several" });
		expect(() => coerceFilterValue("x", undefined, odd)).toThrow("Unhandled filter operator arity");
	});
});

describe("filter edges", () => {
	it("shows a date's time after the day", () => {
		expect(formatFilterDate({ date: "2026-03-16", time: "09:30" }, DEFAULT_FILTER_LABELS, NOW)).toMatch(/ 09:30$/u);
		expect(formatFilterDate({ date: "2026-03-16" }, DEFAULT_FILTER_LABELS, NOW)).not.toContain(":");
	});

	it("negates no operator by toggling the flag", () => {
		expect(negateFilterOperator(undefined, [], false)).toEqual({ operator: null, negated: true });
	});

	it("finds nothing wrong with a range in order", () => {
		const range = createFilterRule({ id: "r", path: ["price"], operator: "between", value: [1, 5] });
		expect(collectFilterIssues(createFilterQuery([range]), () => "range")).toEqual([]);
	});

	it("refuses to move a group into a group nested inside it, and moves it into an unrelated one", () => {
		const inner = createFilterGroup({ id: "inner", rules: [createFilterRule({ id: "a", path: ["name"], operator: "is", value: "x" })] });
		const outer = createFilterGroup({ id: "outer", rules: [createFilterGroup({ id: "middle", rules: [inner] })] });
		const other = createFilterGroup({ id: "other", rules: [createFilterRule({ id: "b", path: ["name"], operator: "is", value: "y" })] });
		const query = createFilterQuery([outer, other]);
		expect(moveFilterNodeTo(query, "outer", "inner", 0)).toBe(query);
		expect(moveFilterNodeTo(query, "outer", "other", 0)).not.toBe(query);
	});
});
