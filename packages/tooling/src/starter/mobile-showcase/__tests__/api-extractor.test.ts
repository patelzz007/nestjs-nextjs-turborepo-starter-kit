import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { extractComponentApis, type ComponentApi } from "../api.ts";
import type { ShowcaseLayout } from "../layout.ts";

/** Starting the TypeScript server takes a few seconds. */
const EXTRACTOR_TIMEOUT_MS = 60_000;

/**
 * A kit of one module whose exports reach every case the extractor decides: defaults from a literal constant, from a
 * computed one and from a declared one, a renamed destructured prop, a component without props, a component-named
 * value that cannot be called, a helper-named value, a `cva` constant, a re-export and a hook.
 */
const BANNER = `
declare function cva(base: string): () => string;
const DEFAULT_TONE = "info";
const DEFAULT_SIZE = Math.max(1, 2);
declare const LIMIT: number;

/** Shows a short message. */
export function Banner({ tone = DEFAULT_TONE, size = DEFAULT_SIZE, limit = LIMIT, label: text = "Hi", ...rest }: { tone?: string; size?: number; limit?: number; label?: string; extra?: boolean }): null {
	return text === rest.toString() ? null : null;
}
export function Divider(): null {
	return null;
}
export const Theme = { dark: true };
export const helperValue = 1;
export const bannerStyles = cva("");
export function useBanner(): string {
	return "";
}
export { Banner as Callout };
`;

/**
 * A component whose props come partly from a third-party package that is neither React nor React Native (left out,
 * and named nowhere), with a default naming a constant the program never declares (shown as written).
 */
const WRAPPED = `
import type { LibProps } from "some-lib";

export function Wrapped({ own = NOT_DECLARED }: LibProps & { own?: string }): null {
	return own === "" ? null : null;
}
`;

function kit(): ShowcaseLayout {
	const appRoot = mkdtempSync(path.join(tmpdir(), "showcase-api-"));
	mkdirSync(path.join(appRoot, "kit/components"), { recursive: true });
	writeFileSync(path.join(appRoot, "kit/components/banner.ts"), BANNER);
	writeFileSync(path.join(appRoot, "kit/components/outside.ts"), "export function Outside(): null {\n\treturn null;\n}\n");
	writeFileSync(path.join(appRoot, "kit/components/wrapped.ts"), WRAPPED);
	mkdirSync(path.join(appRoot, "node_modules/some-lib"), { recursive: true });
	writeFileSync(path.join(appRoot, "node_modules/some-lib/package.json"), JSON.stringify({ name: "some-lib", types: "index.d.ts" }));
	writeFileSync(path.join(appRoot, "node_modules/some-lib/index.d.ts"), "export interface LibProps {\n\tfromLib?: boolean;\n}\n");
	writeFileSync(
		path.join(appRoot, "tsconfig.json"),
		JSON.stringify({
			compilerOptions: { strict: true, target: "es2022", module: "esnext", moduleResolution: "bundler", lib: ["es2022"], noEmit: true, types: [] },
			files: ["kit/components/banner.ts", "kit/components/wrapped.ts"],
		}),
	);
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

describe("extractComponentApis on a small kit", () => {
	let layout: ShowcaseLayout;
	let apis: ComponentApi[];

	beforeAll(() => {
		layout = kit();
		apis = extractComponentApis(layout, [{ slug: "banner", name: "", modules: ["banner", "banner"] }]);
	}, EXTRACTOR_TIMEOUT_MS);

	it("lists the components, hook and re-export once each, the one named after the screen first, leaving out values", () => {
		const [banner] = apis;

		expect(banner?.entries.map((entry) => [entry.name, entry.kind])).toEqual([
			["Banner", "component"],
			["Divider", "component"],
			["Callout", "component"],
			["useBanner", "hook"],
		]);
	});

	it("gives each prop its default: a literal constant's value, otherwise the source text", () => {
		const banner = apis.at(0)?.entries.find((entry) => entry.name === "Banner");

		expect(banner?.description).toBe("Shows a short message.");
		expect(Object.fromEntries(banner?.props.map((prop) => [prop.name, prop.defaultValue]) ?? [])).toEqual({
			tone: '"info"',
			size: "DEFAULT_SIZE",
			limit: "LIMIT",
			label: '"Hi"',
			extra: null,
		});
		expect(apis.at(0)?.entries.find((entry) => entry.name === "Divider")?.props).toEqual([]);
	});

	it(
		"refuses a module with no file, and one outside the type-checked program",
		() => {
			expect(() => extractComponentApis(layout, [{ slug: "x", name: "X", modules: ["missing"] }])).toThrow(
				'the catalog names the kit module "missing", which has no file in kit',
			);
			expect(() => extractComponentApis(layout, [{ slug: "x", name: "X", modules: ["outside"] }])).toThrow("is not part of tsconfig.json's program");
		},
		EXTRACTOR_TIMEOUT_MS,
	);

	it(
		"leaves out props from a package that is neither React nor React Native, and shows an undeclared default as written",
		() => {
			const [wrapped] = extractComponentApis(layout, [{ slug: "wrapped", name: "Wrapped", modules: ["wrapped"] }]);
			const entry = wrapped?.entries.find((candidate) => candidate.name === "Wrapped");

			expect(entry?.props.map((prop) => [prop.name, prop.defaultValue])).toEqual([["own", "NOT_DECLARED"]]);
			expect(entry?.inherits).toEqual([]);
		},
		EXTRACTOR_TIMEOUT_MS,
	);

	it(
		"refuses a tsconfig that opens no project",
		() => {
			expect(() => extractComponentApis({ ...layout, tsconfig: "missing/tsconfig.json" }, [])).toThrow();
		},
		EXTRACTOR_TIMEOUT_MS,
	);
});
