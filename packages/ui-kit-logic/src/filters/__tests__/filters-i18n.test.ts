import { describe, expect, it } from "vitest";

import { formatMessage } from "@workspace/shared";

import { filterIssueLabel, stepPlaceholder } from "../filters-i18n";
import { buildFilterLabels, FILTER_MESSAGES_EN } from "../filters-messages";

const LABELS = buildFilterLabels(FILTER_MESSAGES_EN, (message, values): string => formatMessage("en", message, values));

describe("filterIssueLabel", () => {
	it("words each reason, a missing value and a custom one alike", () => {
		expect(filterIssueLabel("missing-operator", LABELS)).toBe(LABELS.issueOperator);
		expect(filterIssueLabel("incomplete-range", LABELS)).toBe(LABELS.issueRange);
		expect(filterIssueLabel("reversed-range", LABELS)).toBe(LABELS.issueRangeOrder);
		expect(filterIssueLabel("empty-group", LABELS)).toBe(LABELS.issueEmptyGroup);
		expect(filterIssueLabel("missing-value", LABELS)).toBe(LABELS.issueValue);
		expect(filterIssueLabel("custom", LABELS)).toBe(LABELS.issueValue);
	});

	it("uses a field's own words when its issue carries them, and the reason's otherwise", () => {
		expect(filterIssueLabel({ reason: "custom", message: "Pick a weekday" }, LABELS)).toBe("Pick a weekday");
		expect(filterIssueLabel({ reason: "missing-operator", message: "" }, LABELS)).toBe(LABELS.issueOperator);
		expect(filterIssueLabel({ reason: "reversed-range" }, LABELS)).toBe(LABELS.issueRangeOrder);
	});
});

describe("stepPlaceholder", () => {
	it("asks for the field, the operator, then the value", () => {
		expect(stepPlaceholder("field", LABELS)).toBe(LABELS.searchFields);
		expect(stepPlaceholder("operator", LABELS)).toBe(LABELS.searchOperators);
		expect(stepPlaceholder("value", LABELS)).toBe(LABELS.searchOptions);
	});
});
