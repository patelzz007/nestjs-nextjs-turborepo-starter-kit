// Each mobile showcase component's API reference, read from the React Native
// kit's real TypeScript by the shared reader (`../../showcase-core`, the same
// one the web's apps/admin scripts/showcase-api.ts uses). This module owns only
// what is the mobile app's: which kit files a catalog entry documents (its
// `modules`), that inherited props come from React Native or React, and the
// generated modules' shape.
//
// Output: generated/api/<component>.ts (plain data) and generated/api/index.ts
// (each behind a dynamic import, so a docs screen loads only its own).
//
// **Design:** Dependency Inversion — the platform rule (`inheritedFrom`) is
// injected into the shared `KitApiReader`; Single Responsibility — layout and
// output here, TypeScript reading in the core.

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { KitApiReader, orderEntries, pascalCaseOf, uniqueByName, type ApiEntry, type ComponentApi } from "../../showcase-core/index.ts";
import type { ShowcaseCatalogComponent, ShowcaseLayout } from "./layout.ts";

export type { ComponentApi } from "../../showcase-core/index.ts";

const REACT_NATIVE_TYPES = "/react-native/";
const REACT_TYPES = "/@types/react/";
/** The kit folder a bare module name lives in (`button` → `components/button`). */
const COMPONENTS_FOLDER = "components";

/**
 * A catalog module's path inside the kit: a bare name is a component (`components/button`), a path is itself (`lib/use-file-upload`).
 *
 * **How to use:** `kitPathOf("button")` returns `"components/button"`.
 *
 * **Where to use:** resolving a catalog entry's `modules` to kit files and import specifiers.
 */
export function kitPathOf(module: string): string {
	return module.includes("/") ? module : `${COMPONENTS_FOLDER}/${module}`;
}

/**
 * The kit file of a catalog module, or `null` when there is none.
 *
 * **How to use:** `fileOfModule(layout, "button")`.
 *
 * **Where to use:** before reading a module's API, and when checking the catalog for gaps.
 */
export function fileOfModule(layout: ShowcaseLayout, module: string): string | null {
	const base = path.join(layout.appRoot, layout.kitDir, kitPathOf(module));
	return [".tsx", ".ts"].map((extension: string): string => `${base}${extension}`).find((candidate: string): boolean => existsSync(candidate)) ?? null;
}

/**
 * The mobile `InheritancePolicy`: the one-line name of where an inherited prop comes from, or `null` to leave it out.
 *
 * **Design:** the Strategy the shared `KitApiReader` is given for React Native.
 *
 * **Where to use:** passed to `KitApiReader.open` by `extractComponentApis`.
 */
export function inheritedFrom(declarationPath: string): string | null {
	if (declarationPath.includes(REACT_NATIVE_TYPES)) {
		return "React Native props";
	}
	return declarationPath.includes(REACT_TYPES) ? "React props" : null;
}

/**
 * What the catalog misses, sorted: a kit component in no entry and not listed as left out (`notShown`), and a module
 * an entry names that has no file in the kit.
 *
 * **How to use:** `catalogGaps(layout, catalog, ["portal"])` — empty when the catalog is complete.
 *
 * **Where to use:** the app's showcase script, before generating.
 */
export function catalogGaps(layout: ShowcaseLayout, catalog: readonly ShowcaseCatalogComponent[], notShown: readonly string[]): string[] {
	const named = catalog.flatMap((component: ShowcaseCatalogComponent): readonly string[] => component.modules);
	const covered = new Set([...named, ...notShown]);
	const unshown = readdirSync(path.join(layout.appRoot, layout.kitDir, COMPONENTS_FOLDER))
		.filter((file: string): boolean => file.endsWith(".tsx"))
		.map((file: string): string => file.slice(0, -".tsx".length))
		.filter((module: string): boolean => !covered.has(module))
		.map((module: string): string => `kit component "${module}" is in no catalog entry`);
	const missing = named
		.filter((module: string): boolean => fileOfModule(layout, module) === null)
		.map((module: string): string => `catalog module "${module}" has no kit file`);
	return [...unshown, ...missing].sort();
}

/**
 * Every catalog component's API, from the type checker. Starts the TypeScript server once.
 *
 * **How to use:** `extractComponentApis(layout, catalog)`.
 *
 * **Where to use:** `renderShowcaseFiles` when the API reference is rendered.
 */
export function extractComponentApis(layout: ShowcaseLayout, catalog: readonly ShowcaseCatalogComponent[]): ComponentApi[] {
	const tsconfig = path.join(layout.appRoot, layout.tsconfig);
	return KitApiReader.open(tsconfig, path.dirname(tsconfig), inheritedFrom, (reader: KitApiReader): ComponentApi[] =>
		catalog.map((entry: ShowcaseCatalogComponent): ComponentApi => {
			const entries = uniqueByName(
				entry.modules.flatMap((module: string): ApiEntry[] => {
					const file = fileOfModule(layout, module);
					if (file === null) {
						throw new Error(`showcase generator — the catalog names the kit module "${module}", which has no file in ${layout.kitDir}`);
					}
					return reader.entriesOf(file, `${layout.kitAlias}${kitPathOf(module)}`, layout.tsconfig);
				}),
			);
			return { slug: entry.slug, entries: orderEntries(entry.name || pascalCaseOf(entry.slug), entries) };
		}),
	);
}

const GENERATED_HEADER = "// GENERATED by the showcase generator — do not edit by hand.";

/** One component's generated API module. */
export function apiModuleSource(componentApi: ComponentApi): string {
	return `${GENERATED_HEADER}
// The ${componentApi.slug} component's API reference, read from the kit's TypeScript.

import type { ApiEntry } from "../../showcase-api";

export const API_ENTRIES: readonly ApiEntry[] = ${JSON.stringify(componentApi.entries, null, "\t")};
`;
}

/** The index: every component's API module behind a dynamic import. */
export function apiIndexSource(slugs: readonly string[]): string {
	const rows = slugs.map((slug: string): string => `\t[${JSON.stringify(slug)}, async (): Promise<readonly ApiEntry[]> => (await import("./${slug}")).API_ENTRIES],`);
	return `${GENERATED_HEADER}
// Every component's API reference, each loaded only when its docs screen asks for it.

import type { ApiEntry } from "../../showcase-api";

export type LoadApiEntries = () => Promise<readonly ApiEntry[]>;

export const SHOWCASE_API: ReadonlyMap<string, LoadApiEntries> = new Map<string, LoadApiEntries>([
${rows.join("\n")}
]);
`;
}
