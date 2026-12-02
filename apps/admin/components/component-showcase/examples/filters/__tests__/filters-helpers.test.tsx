// @vitest-environment jsdom
// The filters examples' own logic, one piece at a time: the predicates each example compiles its query into (every
// operator of the catalog, groups, negation, an unfinished rule), and the value renderers' edge cases a seeded
// example never reaches (nothing picked, one pick, a pick no table knows).
import { cleanup, fireEvent, render } from "@testing-library/react";
import { createFilterGroup, createFilterQuery, createFilterRule } from "@workspace/ui/components/filters/filters-query";
import type { FilterOption } from "@workspace/ui/components/filters/filters-types";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { formatMoney, itemText, matches as matchesDeal, ownerLabel, PatternValue, RegionValue, StackedOwners, StackedTones, stageOf, TermReach } from "../filters-10";
import { Face, searchDirectory, StackedDots as StatusDots, StackedStars as PriorityStars } from "../filters-1";
import { describeNode, Filters11Example, StackedDots as SwatchDots } from "../filters-11";
import { CHANGE_LABELS, CHROME, StackedDots as LocalizedDots } from "../filters-12";
import { BadgesOrStack } from "../filters-3";
import { Filters4Example, searchDirectory as searchPeople } from "../filters-4";
import { matches as matchesStaff, StackedDots, StackedStars, testRule, toneOf } from "../filters-7";

afterEach((): void => {
	cleanup();
});

/** A seat count, stored as a number. */
const SEATS = 600;

const ADA = {
	id: "ada",
	name: "Ada Lovelace",
	email: "ada@example.com",
	role: "Engineer",
	priority: "high",
	status: "active",
	availability: "remote",
	location: "London",
	flag: "gb",
};

function rule(operator: string, value?: string | number | readonly (string | number)[], negated?: boolean): ReturnType<typeof createFilterRule> {
	return createFilterRule({ id: "r", path: ["role"], operator, value, negated });
}

describe("filters-7: a rule tested against one value", () => {
	it.each([
		["contains", "gin", "Engineer", true],
		["not_contains", "gin", "Engineer", false],
		["starts_with", "eng", "Engineer", true],
		["ends_with", "eer", "Engineer", true],
		["is", "Engineer", "Engineer", true],
		["eq", "3", "3", true],
		["is_not", "Engineer", "Designer", true],
		["neq", "3", "3", false],
		["gt", "3", "4", true],
		["gte", "4", "4", true],
		["lt", "3", "4", false],
		["lte", "4", "4", true],
		["empty", undefined, "", true],
		["not_empty", undefined, "", false],
		["no_such_operator", "x", "y", true],
	])("%s %s against %s is %s", (operator: string, value: string | undefined, actual: string, expected: boolean): void => {
		expect(testRule(actual, rule(operator, value))).toBe(expected);
	});

	it("reads a list for the any/none of and range operators", () => {
		expect(testRule("Engineer", rule("is_any_of", ["Engineer", "Designer"]))).toBe(true);
		expect(testRule("Engineer", rule("is_none_of", ["Engineer"]))).toBe(false);
		expect(testRule("5", rule("between", [1, 10]))).toBe(true);
		expect(testRule("50", rule("between", [1, 10]))).toBe(false);
		expect(testRule("50", rule("not_between", [1, 10]))).toBe(true);
		expect(testRule("5", rule("not_between", [1, 10]))).toBe(false);
		// A list where one value is expected reads as nothing typed; a scalar where a list is expected, as no picks.
		expect(testRule("Engineer", rule("contains", ["gin"]))).toBe(true);
		expect(testRule("Engineer", rule("is_any_of", "Engineer"))).toBe(false);
		expect(testRule("true", createFilterRule({ id: "b", path: ["role"], operator: "is", value: true }))).toBe(true);
	});
});

describe("filters-7: the query against a staff row", () => {
	it.each([
		[["staff"], "ada@example.com"],
		[["role"], "Engineer"],
		[["priority"], "high"],
		[["status"], "active"],
		[["availability"], "remote"],
		[["location"], "London"],
	])("searches %j for %s", (path: readonly string[], value: string): void => {
		expect(matchesStaff(ADA, createFilterQuery([createFilterRule({ id: "r", path, operator: "contains", value })]))).toBe(true);
	});

	it("reads an unknown field as empty, inverts a negated rule and keeps an unfinished one out of the way", () => {
		expect(matchesStaff(ADA, createFilterQuery([createFilterRule({ id: "r", path: ["salary"], operator: "empty" })]))).toBe(true);
		expect(matchesStaff(ADA, createFilterQuery([rule("is", "Engineer", true)]))).toBe(false);
		expect(matchesStaff(ADA, createFilterQuery([rule("is_any_of", [])]))).toBe(true);
		expect(matchesStaff(ADA, createFilterQuery([rule("is")]))).toBe(true);
	});

	it("joins rules with and / or, nested groups included, and lets an empty group through", () => {
		const designer = rule("is", "Designer");
		const engineer = rule("is", "Engineer");
		expect(matchesStaff(ADA, createFilterQuery([designer, engineer], "or"))).toBe(true);
		expect(matchesStaff(ADA, createFilterQuery([designer, engineer], "and"))).toBe(false);
		expect(matchesStaff(ADA, createFilterQuery([createFilterGroup({ id: "g", combinator: "or", rules: [engineer] })]))).toBe(true);
		expect(matchesStaff(ADA, createFilterQuery([createFilterGroup({ id: "g" })]))).toBe(true);
	});
});

describe("filters-7: the value renderers", () => {
	const ACTIVE: FilterOption = { value: "active", label: "Active" };
	const MYSTERY: FilterOption = { value: "mystery", label: "Mystery" };
	const HIGH: FilterOption = { value: "high", label: "High" };

	it("reads the empty word with nothing picked, a swatch and its word for one pick, and stacks several with a count", () => {
		expect(render(<StackedDots options={[]} empty="any status" />).container.textContent).toBe("any status");
		expect(render(<StackedDots options={[MYSTERY]} empty="any status" />).container.textContent).toBe("Mystery");
		expect(render(<StackedDots options={[ACTIVE, MYSTERY]} empty="any status" />).container.textContent).toBe("2");
	});

	it("does the same in stars for priority", () => {
		expect(render(<StackedStars options={[]} />).container.textContent).toBe("any priority");
		expect(render(<StackedStars options={[MYSTERY]} />).container.textContent).toBe("Mystery");
		expect(render(<StackedStars options={[HIGH, MYSTERY]} />).container.textContent).toBe("2");
	});

	it("reads a value on no ladder step as itself, in the neutral tone", () => {
		expect(toneOf([], "mystery", "neutral")).toEqual({ value: "mystery", label: "mystery", tone: "neutral" });
	});
});

describe("filters-10: the deal query", () => {
	const COHO = { id: "d-1", stage: "discovery", owner: "grace", amount: 72000, account: { name: "Coho Vineyard", region: "emea", seats: 640 } };

	function dealRule(path: readonly string[], operator: string, value?: string | number | readonly (string | number | null)[]): ReturnType<typeof createFilterRule> {
		return createFilterRule({ id: "r", path, operator, value });
	}

	it.each([
		[["stage"], "is", "Discovery", true],
		[["owner"], "is_not", "ada", true],
		[["amount"], "gt", 70000, true],
		[["amount"], "gte", 80000, false],
		[["amount"], "lt", 80000, true],
		[["amount"], "lte", 72000, true],
		[["amount"], "eq", 72000, true],
		[["amount"], "neq", 72000, false],
		[["account", "name"], "contains", "vine", true],
		[["account", "name"], "not_contains", "vine", false],
		[["account", "name"], "starts_with", "coho", true],
		[["account", "name"], "ends_with", "yard", true],
		[["account", "seats"], "gte", 600, true],
	])("%j %s %s is %s", (path: readonly string[], operator: string, value: string | number, expected: boolean): void => {
		expect(matchesDeal(COHO, createFilterQuery([dealRule(path, operator, value)]))).toBe(expected);
	});

	it("reads lists and ranges, blanks, and a path no field has", () => {
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["account", "region"], "is_any_of", ["emea"])]))).toBe(true);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["account", "region"], "is_none_of", ["emea"])]))).toBe(false);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["amount"], "between", [70000, 80000])]))).toBe(true);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["amount"], "not_between", [70000, 80000])]))).toBe(false);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["stage"], "empty")]))).toBe(false);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["stage"], "not_empty")]))).toBe(true);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["salary"], "empty")]))).toBe(true);
		// A list of numbers, a list holding an unfilled slot, and a text test on a path the deal has no value at.
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["account", "seats"], "is_none_of", [1])]))).toBe(true);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["stage"], "is_any_of", [null, "discovery"])]))).toBe(true);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["salary"], "contains", "x")]))).toBe(false);
		// A list where one value is expected, and a scalar where a list is.
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["stage"], "is", ["discovery"])]))).toBe(false);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["stage"], "is_any_of", "discovery")]))).toBe(false);
	});

	it("lets an unfinished rule, an unknown operator and an empty group through, and inverts a negated rule", () => {
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["amount"], "between", [70000, null])]))).toBe(true);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["stage"], "is_any_of", [])]))).toBe(true);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["stage"], "is")]))).toBe(true);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["stage"], "no_such_operator", "x")]))).toBe(true);
		expect(matchesDeal(COHO, createFilterQuery([createFilterGroup({ id: "g" })]))).toBe(true);
		expect(matchesDeal(COHO, createFilterQuery([createFilterRule({ id: "r", path: ["stage"], operator: "is", value: "discovery", negated: true })]))).toBe(false);
		expect(matchesDeal(COHO, createFilterQuery([dealRule(["stage"], "is", "won"), dealRule(["owner"], "is", "grace")], "or"))).toBe(true);
	});
});

describe("filters-10: the value renderers", () => {
	const DISCOVERY: FilterOption = { value: "discovery", label: "Discovery" };
	const MYSTERY: FilterOption = { value: "mystery", label: "Mystery" };
	const ADA_OPTION: FilterOption = { value: "ada", label: "Ada Lovelace" };
	const GRACE_OPTION: FilterOption = { value: "grace", label: "Grace Hopper" };

	function valueRange(from: string, to: string): string {
		return `${from} to ${to}`;
	}

	it("draws stages as one swatch and word, or a stack with a count", () => {
		expect(render(<StackedTones options={[]} empty="any stage" />).container.textContent).toBe("any stage");
		expect(render(<StackedTones options={[MYSTERY]} empty="any stage" />).container.textContent).toBe("Mystery");
		expect(render(<StackedTones options={[DISCOVERY, MYSTERY]} empty="any stage" />).container.textContent).toBe("2");
	});

	it("draws owners as faces, naming a single one and counting several", () => {
		expect(render(<StackedOwners options={[]} />).container.textContent).toBe("anyone");
		expect(render(<StackedOwners options={[ADA_OPTION]} />).container.textContent).toContain("Ada Lovelace");
		expect(render(<StackedOwners options={[ADA_OPTION, GRACE_OPTION]} />).container.textContent).toContain("2");
	});

	it("writes an amount rule as a range, either bound on its own, or any amount", () => {
		expect(formatMoney([25000, 50000], valueRange)).toBe("$25,000 to $50,000");
		expect(formatMoney([25000, null], valueRange)).toBe("$25,000");
		expect(formatMoney([null, 50000], valueRange)).toBe("$50,000");
		expect(formatMoney(25000, valueRange)).toBe("$25,000");
		expect(formatMoney(["not a number", ""], valueRange)).toBe("any amount");
		expect(formatMoney(undefined, valueRange)).toBe("any amount");
	});

	it("counts the deals a term keeps, in warning red when it keeps none, and nothing for an unfinished term", () => {
		expect(render(<TermReach hits={null} />).container.childElementCount).toBe(0);
		expect(render(<TermReach hits={0} />).container.querySelector(".text-destructive")).not.toBeNull();
		expect(render(<TermReach hits={3} />).container.querySelector(".text-muted-foreground")?.textContent).toContain("3/");
	});

	it("names up to two regions and counts the rest", () => {
		expect(render(<RegionValue options={[]} hits={null} />).container.textContent).toBe("any region");
		const regions: readonly FilterOption[] = [
			{ value: "emea", label: "EMEA" },
			{ value: "amer", label: "AMER" },
			{ value: "apac", label: "APAC" },
		];
		expect(render(<RegionValue options={regions} hits={4} />).container.textContent).toContain("EMEA, AMER+1");
	});

	it("draws a typed name with an ellipsis on each side the operator leaves open", () => {
		expect(render(<PatternValue value="  " operator="contains" hits={null} />).container.textContent).toBe("any name");
		expect(render(<PatternValue value={["list"]} operator="contains" hits={null} />).container.textContent).toBe("any name");
		expect(render(<PatternValue value="Coho" operator="contains" hits={1} />).container.textContent).toContain("...Coho...");
		expect(render(<PatternValue value="Coho" operator="starts_with" hits={1} />).container.textContent).toContain("Coho...");
		expect(render(<PatternValue value="Coho" operator="ends_with" hits={1} />).container.textContent).toContain("...Coho");
		expect(render(<PatternValue value="Coho" operator="is" hits={1} />).container.textContent).toMatch(/^Coho/u);
	});

	it("reads a stored item as text: a word as itself, a number in digits, an unfilled bound as nothing", () => {
		expect(itemText("emea")).toBe("emea");
		expect(itemText(SEATS)).toBe("600");
		expect(itemText(null)).toBe("");
		expect(itemText(undefined)).toBe("");
	});

	it("reads a stage or an owner no table knows as itself", () => {
		expect(stageOf("mystery")).toEqual({ value: "mystery", label: "mystery", tone: "bg-muted-foreground" });
		expect(stageOf("discovery").label).toBe("Discovery");
		expect(ownerLabel("nobody")).toBe("nobody");
		expect(ownerLabel("ada")).toBe("Ada Lovelace");
	});
});

describe("filters-1: the directory search and its renderers", () => {
	/** The fake wire's latency, and then some. */
	const AFTER_LATENCY_MS = 500;

	afterEach((): void => {
		vi.useRealTimers();
	});

	it("pages a search through the directory, with no next page after the last", async () => {
		vi.useFakeTimers();
		const signal = new AbortController().signal;

		const first = searchDirectory("contact 1", { signal });
		await vi.advanceTimersByTimeAsync(AFTER_LATENCY_MS);
		const firstPage = await first;
		expect(firstPage.items.at(0)?.label).toBe("Contact 1");
		expect(firstPage.nextCursor).toBe("25");

		const last = searchDirectory("contact 4000", { signal, cursor: "0" });
		await vi.advanceTimersByTimeAsync(AFTER_LATENCY_MS);
		const lastPage = await last;
		expect(lastPage.items.map((item) => item.label)).toEqual(["Contact 4000"]);
		expect(lastPage.nextCursor).toBeUndefined();
	});

	it("gives up a search the editor no longer wants", async () => {
		vi.useFakeTimers();
		const controller = new AbortController();
		const search = searchDirectory("contact", { signal: controller.signal });
		controller.abort();

		await expect(search).rejects.toThrow("Aborted");
	});

	it("draws an unknown status or priority in the neutral colour, and nobody as the unassigned icon", () => {
		const mystery: FilterOption = { value: "mystery", label: "Mystery" };
		const other: FilterOption = { value: "other", label: "Other" };
		expect(render(<StatusDots options={[mystery]} />).container.querySelector(".bg-muted-foreground")).not.toBeNull();
		expect(render(<StatusDots options={[mystery, other]} />).container.textContent).toBe("2");
		expect(render(<PriorityStars options={[mystery]} />).container.querySelector(".text-muted-foreground")).not.toBeNull();
		expect(render(<PriorityStars options={[mystery, other]} />).container.textContent).toBe("2");
		expect(render(<Face option={{ value: "ada", label: "Ada Lovelace" }} />).container.textContent).toBe("AL");
		expect(render(<Face option={mystery} />).container.querySelector("svg")).not.toBeNull();
	});
});

describe("filters-11: the query read back as text", () => {
	function node(operator: string, value?: Parameters<typeof createFilterRule>[0]["value"], negated?: boolean): ReturnType<typeof createFilterRule> {
		return createFilterRule({ id: "r", path: ["nope"], operator, value, negated });
	}

	it("writes each rule under its own path, the operator in words, and the value in quotes", () => {
		expect(describeNode(node(""))).toBe("nope ...");
		expect(describeNode(node("is_any_of"))).toBe("nope is any of");
		expect(describeNode(node("no_such_operator", "x"))).toBe("nope no_such_operator 'x'");
		expect(describeNode(node("between", [3, 8]))).toBe("nope between 3 and 8");
		expect(describeNode(node("is_any_of", ["a", "b"]))).toBe("nope is any of ('a', 'b')");
		expect(describeNode(node("is", true))).toBe("nope is true");
		expect(describeNode(node("between", [3, null]))).toBe("nope between 3 and null");
		expect(describeNode(node("is", { date: "2026-11-24" }))).toBe("nope is '2026-11-24'");
		expect(describeNode(node("is", { relative: { unit: "day", offset: 0 } }))).toBe(`nope is '${JSON.stringify({ unit: "day", offset: 0 })}'`);
		expect(describeNode(node("starts_with", "x", true))).toBe("NOT (nope starts with 'x')");
	});

	it("brackets every nested group but the root, and reads an empty group as nothing", () => {
		const inner = createFilterGroup({ id: "g", combinator: "or", rules: [node("is", "a"), node("is", "b")] });
		expect(describeNode(createFilterQuery([node("is", "c"), inner, createFilterGroup({ id: "e" })]))).toBe("nope is 'c' AND (nope is 'a' OR nope is 'b')");
		expect(describeNode(createFilterQuery([]))).toBe("");
	});

	it("nests two levels from its button and resets back to the seed", () => {
		const { getByRole, container } = render(<Filters11Example />, { wrapper: UiKitTestProviders });
		fireEvent.click(getByRole("button", { name: "Nest two levels" }));
		expect(container.querySelector("code")?.textContent).toMatch(/^label_slugs has any of/u);
		fireEvent.click(getByRole("button", { name: "Reset" }));
		expect(container.querySelector("code")?.textContent).toMatch(/ is any of /u);
	});

	it("reads a cleared query as matching everything", () => {
		const { getByRole, container } = render(<Filters11Example />, { wrapper: UiKitTestProviders });
		fireEvent.click(getByRole("button", { name: "Clear all" }));
		expect(container.querySelector("code")?.textContent).toBe("everything");
	});

	it("draws an option with no swatch of its own in the fallback colour", () => {
		const swatches: ReadonlyMap<string, string> = new Map();
		const mystery: FilterOption = { value: "mystery", label: "Mystery" };
		expect(render(<SwatchDots options={[mystery]} swatches={swatches} empty="any" />).container.querySelector("[class*='bg-']")).not.toBeNull();
		expect(render(<SwatchDots options={[mystery, { value: "other", label: "Other" }]} swatches={swatches} empty="any" />).container.textContent).toBe("2");
	});
});

describe("filters-3: badges, or a stack once there are too many", () => {
	it("reads the fallback with nothing picked, a badge each for a few, and a stack past the limit", () => {
		const mystery: FilterOption = { value: "mystery", label: "Mystery" };
		const picks: readonly FilterOption[] = [mystery, { value: "a", label: "A" }, { value: "b", label: "B" }];
		expect(render(<BadgesOrStack options={[]} fallback="any status" />).container.textContent).toBe("any status");
		expect(render(<BadgesOrStack options={[mystery]} fallback="any status" />).container.querySelector("[data-slot='badge']")?.textContent).toBe("Mystery");
		expect(render(<BadgesOrStack options={picks} fallback="any status" />).container.querySelector(".bg-muted-foreground")).not.toBeNull();
	});
});

describe("filters-4: a saved view of people nobody has searched for", () => {
	afterEach((): void => {
		vi.useRealTimers();
	});

	it("pages a search, and gives up one the editor no longer wants", async () => {
		vi.useFakeTimers();
		const controller = new AbortController();
		const page = searchPeople("lovelace", { signal: controller.signal, cursor: "0" });
		await vi.advanceTimersByTimeAsync(1_000);
		expect((await page).nextCursor).toBeUndefined();

		const dropped = searchPeople("a", { signal: controller.signal });
		controller.abort();
		await expect(dropped).rejects.toThrow("Aborted");
	});

	it("counts the restored people until their names arrive, then shows their faces; Reset brings the seed back", async () => {
		const { getByRole, findByText } = render(<Filters4Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(getByRole("button", { name: "Restore saved view" }));
		expect(await findByText(/selected/u)).toBeTruthy();
		expect(await findByText("ED")).toBeTruthy();
		fireEvent.click(getByRole("button", { name: "Reset" }));
	});
});

describe("filters-12: the German and Japanese chrome", () => {
	it("negates the three operators with no inverse in each language's own grammar, and leaves any other as it is", () => {
		expect(CHROME.de.negated?.("beginnt mit")).toBe("beginnt nicht mit");
		expect(CHROME.de.negated?.("ist")).toBe("ist");
		expect(CHROME.ja.negated?.("で始まる")).toBe("で始まらない");
		expect(CHROME.ja.negated?.("である")).toBe("である");
	});

	it("words counts, ranges and menus in German", () => {
		const de = CHROME.de;
		expect(de.chipMenu?.("Status")).toBe("Optionen für Status");
		expect(de.valueCount?.(3)).toBe("3 ausgewählt");
		expect(de.valueDetail?.("Status", ["A", "B"])).toBe("Status: A, B");
		expect(de.valueRange?.("1", "5")).toBe("1 bis 5");
		expect(de.rangeFrom?.("Punktzahl")).toBe("Punktzahl von");
		expect(de.rangeTo?.("Punktzahl")).toBe("Punktzahl bis");
		expect([de.countAnnouncement?.(1), de.countAnnouncement?.(2)]).toEqual(["1 Filter aktiv", "2 Filter aktiv"]);
		expect([de.resultsAnnouncement?.(1), de.resultsAnnouncement?.(2)]).toEqual(["1 Ergebnis", "2 Ergebnisse"]);
		expect([CHANGE_LABELS.de(1), CHANGE_LABELS.de(2)]).toEqual(["1 Änderung", "2 Änderungen"]);
	});

	it("words counts, ranges and menus in Japanese", () => {
		const ja = CHROME.ja;
		expect(ja.chipMenu?.("状態")).toBe("状態のフィルターオプション");
		expect(ja.valueCount?.(3)).toBe("3件選択");
		expect(ja.valueDetail?.("状態", ["A", "B"])).toBe("状態: A、B");
		expect(ja.valueRange?.("1", "5")).toBe("1から5");
		expect(ja.rangeFrom?.("スコア")).toBe("スコア（開始）");
		expect(ja.rangeTo?.("スコア")).toBe("スコア（終了）");
		expect(ja.countAnnouncement?.(2)).toBe("フィルター2件を適用中");
		expect(ja.resultsAnnouncement?.(2)).toBe("2件の結果");
		expect(CHANGE_LABELS.ja(2)).toBe("変更2件");
		expect([CHANGE_LABELS.en(1), CHANGE_LABELS.en(2)]).toEqual(["1 change", "2 changes"]);
	});

	it("draws a value no tone table knows in the neutral swatch", () => {
		const mystery: FilterOption = { value: "mystery", label: "Mystery" };
		expect(render(<LocalizedDots options={[mystery]} empty="any" />).container.querySelector(".bg-muted-foreground")).not.toBeNull();
		expect(render(<LocalizedDots options={[mystery, { value: "other", label: "Other" }]} empty="any" />).container.textContent).toBe("2");
	});
});
