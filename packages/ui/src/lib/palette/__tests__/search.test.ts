// The command palette's search: a prefix picks the scope, a query matches a title, its breadcrumb, an alias or the
// same words without "go to"-style fillers, and a near-miss of three letters or more suggests the closest item.
import { describe, expect, it } from "vitest";

import { findSuggestion, matchesQuery, parseInput } from "../search";
import type { PaletteSearchableItem } from "../types";

function item(title: string): PaletteSearchableItem {
	return { id: title.toLowerCase(), title, url: `/${title.toLowerCase()}`, section: "Main", breadcrumb: [] };
}

const ALIASES: Readonly<Record<string, readonly string[]>> = { people: ["Users"], money: ["Billing"] };

describe("parseInput", () => {
	it("picks the scope from a leading >, / or #, and searches everything otherwise", () => {
		expect(parseInput("> theme")).toEqual({ scope: "commands", query: "theme" });
		expect(parseInput("/ users")).toEqual({ scope: "files", query: "users" });
		expect(parseInput("  # language")).toEqual({ scope: "settings", query: "language" });
		expect(parseInput("users")).toEqual({ scope: "all", query: "users" });
	});
});

describe("matchesQuery", () => {
	it("matches the title or the breadcrumb, ignoring case", () => {
		expect(matchesQuery("Invites", ["Users"], "USERS")).toBe(true);
		expect(matchesQuery("Invites", [], "billing")).toBe(false);
	});

	it("matches an alias, or the start of one", () => {
		expect(matchesQuery("Users", [], "people", ALIASES)).toBe(true);
		expect(matchesQuery("Billing", [], "mon", ALIASES)).toBe(true);
		expect(matchesQuery("Users", [], "money", ALIASES)).toBe(false);
	});

	it("matches the words that are left once fillers like 'take me to' are dropped, alias included", () => {
		expect(matchesQuery("Billing", [], "take me to billing")).toBe(true);
		expect(matchesQuery("Users", [], "show me people", ALIASES)).toBe(true);
		expect(matchesQuery("Users", [], "go to reports", ALIASES)).toBe(false);
	});
});

describe("findSuggestion", () => {
	const CANDIDATES = [item("Users"), item("Billing"), item("Reports")];

	it("suggests nothing for fewer than three letters", () => {
		expect(findSuggestion("us", CANDIDATES)).toBeNull();
	});

	it("suggests the closest title within a third of the query's length", () => {
		expect(findSuggestion("biling", CANDIDATES)?.title).toBe("Billing");
		expect(findSuggestion("zzzzzz", CANDIDATES)).toBeNull();
	});

	it("counts insertions, deletions and substitutions alike", () => {
		// "reprots" → "reports" is two substitutions; "usrs" → "users" one insertion; "bbilling" → "billing" one deletion.
		expect(findSuggestion("reprots", CANDIDATES)?.title).toBe("Reports");
		expect(findSuggestion("usrs", CANDIDATES)?.title).toBe("Users");
		expect(findSuggestion("bbilling", CANDIDATES)?.title).toBe("Billing");
		expect(findSuggestion("abcdefghi", [item("")])).toBeNull();
	});
});
