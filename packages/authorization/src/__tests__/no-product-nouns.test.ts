import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// The kit is generic by construction (decision for phase 6): no catalogue resource, no role template, no tenant role,
// no database role of the product may appear in its source. A product noun here means product rules leaked in.

const SOURCE_ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The product's catalogue resources, role templates and database roles that must never appear. */
const PRODUCT_NOUNS: readonly string[] = [
	"REWARD",
	"REDEMPTION",
	"CLAIM",
	"MERCHANT",
	"KYB",
	"KANBAN",
	"GITHUB",
	"TERMINAL",
	"BROADCAST",
	"INVENTORY",
	"ORDER",
	"PAYMENT",
	"PRODUCT",
	"ADMIN_DASHBOARD",
	"DEVTOOLS",
	"LOAD_TEST",
	"CUSTOMER_BAN",
	"FEATURE_FLAG",
	"Location Manager",
	"Location Staff",
	"Platform Developer",
	"app_runtime",
	"analytics_consumer",
];

/** Every non-test source file under `src/`. */
function sourceFiles(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry): string[] => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) {
			return entry.name === "__tests__" ? [] : sourceFiles(path);
		}
		return entry.name.endsWith(".ts") ? [path] : [];
	});
}

describe("the package stays generic", () => {
	it("names none of the product's catalogue nouns, role templates or database roles", () => {
		const files = sourceFiles(SOURCE_ROOT);
		const leaks = files.flatMap((file): string[] => {
			const source = readFileSync(file, "utf8");
			return PRODUCT_NOUNS.filter((noun: string): boolean => new RegExp(`\\b${noun}\\b`, "u").test(source)).map((noun: string): string => `${file}: ${noun}`);
		});

		expect(files.length).toBeGreaterThan(0);
		expect(leaks).toEqual([]);
	});
});
