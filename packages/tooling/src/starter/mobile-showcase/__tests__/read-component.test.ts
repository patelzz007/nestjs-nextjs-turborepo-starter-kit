import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { examplesOf, readComponent } from "../features.ts";
import type { ShowcaseLayout } from "../layout.ts";

const FEATURE = { id: "c-banner-1", label: "Default", description: "The default banner.", file: "banner-1", export: "Banner1Example" };

/** An app whose `banner` folder holds the given files. */
function app(files: Readonly<Record<string, string>>): ShowcaseLayout {
	const appRoot = mkdtempSync(path.join(tmpdir(), "showcase-features-"));
	const folder = path.join(appRoot, "examples/banner");
	mkdirSync(folder, { recursive: true });
	for (const [name, content] of Object.entries(files)) {
		writeFileSync(path.join(folder, name), content);
	}
	return {
		appRoot,
		examplesDir: "examples",
		generatedDir: "generated",
		kitDir: "kit",
		kitAlias: "@kit/",
		tsconfig: "tsconfig.json",
		anchorOf: (label: string): string => label.toLowerCase(),
		fences: { api: "api", example: "example" },
	};
}

describe("readComponent", () => {
	it("reads a component without guidelines as having none", () => {
		const layout = app({ "features.json": JSON.stringify([FEATURE]), "banner-1.tsx": "export function Banner1Example() {}\n" });

		expect(readComponent(layout, "banner")).toMatchObject({ slug: "banner", features: [{ id: "c-banner-1", anchor: "default" }], guidelines: [] });
	});

	it("refuses a feature whose example file does not exist", () => {
		const layout = app({ "features.json": JSON.stringify([FEATURE]) });

		expect(() => readComponent(layout, "banner")).toThrow("examples/banner: names banner-1.tsx, which does not exist");
	});
});

describe("examplesOf", () => {
	it("lists an example file used by two features once", () => {
		const layout = app({
			"features.json": JSON.stringify([FEATURE, { ...FEATURE, id: "c-banner-2", label: "Again" }]),
			"banner-1.tsx": "export function Banner1Example() {}\n",
		});

		expect(examplesOf(readComponent(layout, "banner")).map((example) => example.file)).toEqual(["banner-1"]);
	});
});
