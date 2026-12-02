import { z } from "zod";

import type { PaletteSearchableItem } from "@workspace/ui/lib/palette/types";

const FILLER_WORDS: readonly string[] = [
	"go to",
	"show me",
	"navigate to",
	"open",
	"take me to",
	"i want",
	"find",
	"view",
	"see",
	"show",
	"go",
	"take me",
	"bring me",
	"jump to",
	"head to",
];

function stripFillerWords(input: string): string {
	let result = input.toLowerCase().trim();
	for (const filler of FILLER_WORDS) {
		result = result.replace(new RegExp(`^${filler}\\s+`, "i"), "");
		result = result.replace(new RegExp(`\\s+${filler}\\s+`, "i"), " ");
	}
	return result.trim();
}

/**
 * Edits (insert, delete, substitute) from `a` to `b`, one row of the table at a time: each row is built from the one
 * above, carrying the diagonal and left neighbours, so no cell is ever read by an index that might be missing.
 */
function levenshteinDistance(a: string, b: string): number {
	let previous: readonly number[] = Array.from({ length: b.length + 1 }, (_unused: undefined, index: number): number => index);
	let distance = b.length;
	for (let row = 1; row <= a.length; row += 1) {
		const sourceChar = a.charAt(row - 1);
		let diagonal = row - 1;
		let left = row;
		const rest = previous.slice(1).map((above: number, column: number): number => {
			const value = Math.min(above + 1, left + 1, diagonal + (sourceChar === b.charAt(column) ? 0 : 1));
			diagonal = above;
			left = value;
			return value;
		});
		previous = [row, ...rest];
		distance = left;
	}
	return distance;
}

export const ScopeTypeSchema = z.enum(["all", "commands", "files", "settings"]);

export type ScopeType = z.output<typeof ScopeTypeSchema>;

export const ParsedInputSchema = z.object({
	scope: ScopeTypeSchema,
	query: z.string(),
});

export type ParsedInput = z.output<typeof ParsedInputSchema>;

export function parseInput(input: string): ParsedInput {
	const trimmed = input.trimStart();
	if (trimmed.startsWith(">")) {
		return { scope: "commands", query: trimmed.slice(1).trimStart() };
	}
	if (trimmed.startsWith("/")) {
		return { scope: "files", query: trimmed.slice(1).trimStart() };
	}
	if (trimmed.startsWith("#")) {
		return { scope: "settings", query: trimmed.slice(1).trimStart() };
	}
	return { scope: "all", query: trimmed };
}

export function matchesQuery(itemTitle: string, itemBreadcrumb: readonly string[], rawQuery: string, aliasMap: Readonly<Record<string, readonly string[]>> = {}): boolean {
	const searchText = `${itemTitle} ${itemBreadcrumb.join(" ")}`.toLowerCase();
	const q = rawQuery.toLowerCase().trim();

	if (searchText.includes(q)) {
		return true;
	}

	if (aliasMap[q]?.some((t) => itemTitle.toLowerCase().includes(t.toLowerCase())) === true) {
		return true;
	}

	for (const [alias, targets] of Object.entries(aliasMap)) {
		if (alias.includes(q) && targets.some((t) => itemTitle.toLowerCase().includes(t.toLowerCase()))) {
			return true;
		}
	}

	const stripped = stripFillerWords(rawQuery);
	if (stripped.length > 0 && stripped !== rawQuery.toLowerCase().trim()) {
		if (searchText.includes(stripped)) {
			return true;
		}
		if (aliasMap[stripped]?.some((t) => itemTitle.toLowerCase().includes(t.toLowerCase())) === true) {
			return true;
		}
	}

	return false;
}

export function findSuggestion(query: string, candidates: readonly PaletteSearchableItem[]): PaletteSearchableItem | null {
	if (query.length < 3) {
		return null;
	}
	const q = query.toLowerCase().trim();
	let bestItem: PaletteSearchableItem | null = null;
	let bestDist = Number.POSITIVE_INFINITY;
	for (const item of candidates) {
		const dist = levenshteinDistance(q, item.title.toLowerCase());
		if (dist < bestDist && dist <= Math.ceil(q.length / 3)) {
			bestDist = dist;
			bestItem = item;
		}
	}
	return bestItem;
}
