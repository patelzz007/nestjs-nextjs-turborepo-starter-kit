// `pnpm showcase:generate` writes each showcase component's API reference from the
// kit's real TypeScript, through the reader every showcase shares
// (`@workspace/tooling/showcase-core`, the same one the mobile showcase uses).
// This script owns only what is the web's:
//
// - Which modules: the kit modules a component's examples import that belong to
//   it (`<kit>/<slug>.tsx`, `<kit>/<slug>-*.tsx`, or anything under
//   `<kit>/<slug>/`, where `<kit>` is `KIT_LAYOUT.componentsDir`), or the list
//   in its folder's `api.json`.
// - Where an inherited prop comes from: a Base UI part, or the HTML element.
// - Output: generated/api/<component>.ts (plain data) and generated/api/index.ts
//   (each behind a dynamic import, so a docs page loads only its own).
//
// **Design:** Dependency Inversion — the web's inheritance rule (`inheritedFrom`)
// is injected into the shared `KitApiReader`; Single Responsibility — module
// discovery and output here, TypeScript reading in the core.
//
// The showcase test checks the committed files match what this produces.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { KitApiReader, orderEntries as orderEntriesByPrimary, pascalCaseOf, uniqueByName, type ApiEntry, type ComponentApi } from "@workspace/tooling/showcase-core";
import { z } from "zod";

import { EXAMPLES_DIR, GENERATED_DIR } from "./showcase-features.ts";

export type { ApiEntry, ApiEntryKind, ApiProp, ComponentApi } from "@workspace/tooling/showcase-core";

/** The generated API modules, relative to the repository root. */
export const API_DIR = `${GENERATED_DIR}/api`;
export const API_INDEX_FILE = `${API_DIR}/index.ts`;

/** Where the kit lives, and the alias its consumers import it by. */
export interface KitLayout {
	/** Folder of the kit's components, relative to the repository root. */
	readonly componentsDir: string;
	/** The import specifier prefix that resolves to `componentsDir`. */
	readonly componentsAlias: string;
	/** Other kit folders an `api.json` may name (hooks), by alias → folder. */
	readonly otherAliases: Readonly<Record<string, string>>;
	/** The tsconfig whose program type-checks the kit. */
	readonly tsconfig: string;
	/** The alias the generated modules import the showcase from. */
	readonly showcaseAlias: string;
}

export const KIT_LAYOUT: KitLayout = {
	// The kit is the workspace's `@workspace/ui` package, beside this app.
	componentsDir: "../../packages/ui/src/components",
	componentsAlias: "@workspace/ui/components/",
	otherAliases: { "@workspace/ui/hooks/": "../../packages/ui/src/hooks/" },
	tsconfig: "tsconfig.json",
	showcaseAlias: "@/components/component-showcase",
};

const API_OVERRIDE = "api.json";
const IMPORT_SPECIFIER = /from\s+"(?<specifier>[^"]+)"/gu;
const BASE_UI_PART = /\/@base-ui\/react\/(?:esm\/|cjs\/)?(?<part>[a-z-]+)\//u;
/** Base UI's shared plumbing: its props are the element's, not a part's. */
const BASE_UI_PLUMBING = new Set(["internals", "utils", "use-render", "merge-props", "types"]);
const REACT_TYPES = "/@types/react/";

const ApiOverrideSchema = z.strictObject({
	/** Kit modules by import specifier, e.g. `@workspace/ui/hooks/use-file-upload`. */
	modules: z.array(z.string().min(1)).min(1),
});

/** A kit module of `slug`: its own file, a `<slug>-…` sibling, or a file in its folder. */
export function belongsTo(slug: string, modulePath: string): boolean {
	const [first, second] = modulePath.split("/");
	if (second !== undefined) {
		return first === slug;
	}
	return first === slug || (first ?? "").startsWith(`${slug}-`);
}

/** The kit module specifiers `source` imports (`@workspace/ui/components/x` → `x`). */
export function kitImportsOf(source: string, layout: KitLayout): string[] {
	return [...source.matchAll(IMPORT_SPECIFIER)]
		.map((match): string => match.groups?.specifier ?? "")
		.filter((specifier: string): boolean => specifier.startsWith(layout.componentsAlias))
		.map((specifier: string): string => specifier.slice(layout.componentsAlias.length));
}

/** The modules documented for `slug`, as import specifiers: the ones its examples import that belong to it. */
export function apiModulesOf(slug: string, exampleSources: readonly string[], layout: KitLayout): string[] {
	const modules = new Set(
		exampleSources.flatMap((source: string): string[] => kitImportsOf(source, layout)).filter((modulePath: string): boolean => belongsTo(slug, modulePath)),
	);
	return [...modules].sort().map((modulePath: string): string => `${layout.componentsAlias}${modulePath}`);
}

/** The repository-relative file an import specifier names, or `null` outside the kit. */
export function fileOfSpecifier(root: string, specifier: string, layout: KitLayout): string | null {
	const aliases: readonly [string, string][] = [[layout.componentsAlias, `${layout.componentsDir}/`], ...Object.entries(layout.otherAliases)];
	for (const [alias, folder] of aliases) {
		if (specifier.startsWith(alias)) {
			const base = path.join(root, folder, specifier.slice(alias.length));
			const file = [".tsx", ".ts", "/index.tsx", "/index.ts"]
				.map((extension: string): string => `${base}${extension}`)
				.find((candidate: string): boolean => existsSync(candidate));
			return file ?? null;
		}
	}
	return null;
}

/**
 * The web `InheritancePolicy`: the one-line name of where an inherited prop comes from, or `null` to leave it out.
 *
 * **Design:** the Strategy the shared `KitApiReader` is given for Base UI + HTML.
 */
export function inheritedFrom(declarationPath: string): string | null {
	const basePart = BASE_UI_PART.exec(declarationPath)?.groups?.part;
	if (basePart !== undefined) {
		return BASE_UI_PLUMBING.has(basePart) ? "HTML attributes" : `Base UI ${basePart} props`;
	}
	return declarationPath.includes(REACT_TYPES) ? "HTML attributes" : null;
}

/** The modules each component documents: its `api.json`, or the ones its examples import. */
export function readApiModules(root: string, layout: KitLayout): ReadonlyMap<string, readonly string[]> {
	const dir = path.join(root, EXAMPLES_DIR);
	const slugs = readdirSync(dir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && entry.name !== "__tests__")
		.map((entry) => entry.name)
		.sort();
	return new Map(
		slugs.map((slug: string): [string, readonly string[]] => {
			const override = path.join(dir, slug, API_OVERRIDE);
			if (existsSync(override)) {
				const parsed = ApiOverrideSchema.safeParse(JSON.parse(readFileSync(override, "utf8")));
				if (!parsed.success) {
					throw new Error(`${EXAMPLES_DIR}/${slug}/${API_OVERRIDE}: ${parsed.error.message}`);
				}
				return [slug, parsed.data.modules];
			}
			const sources = readdirSync(path.join(dir, slug))
				.filter((name: string): boolean => name.endsWith(".tsx"))
				.map((name: string): string => readFileSync(path.join(dir, slug, name), "utf8"));
			return [slug, apiModulesOf(slug, sources, layout)];
		}),
	);
}

/** Reading order for the page of `slug`: the component it is named after first (the shared order). */
export function orderEntries(slug: string, entries: readonly ApiEntry[]): ApiEntry[] {
	return orderEntriesByPrimary(pascalCaseOf(slug), entries);
}

/** Every component's API, from the type checker. Spawns the TypeScript server once. */
export function extractComponentApis(root: string, modulesBySlug: ReadonlyMap<string, readonly string[]>, layout: KitLayout): ComponentApi[] {
	return KitApiReader.open(path.join(root, layout.tsconfig), root, inheritedFrom, (reader: KitApiReader): ComponentApi[] =>
		[...modulesBySlug].map(([slug, modules]): ComponentApi => {
			const entries = uniqueByName(
				modules.flatMap((moduleSpecifier: string): ApiEntry[] => {
					const file = fileOfSpecifier(root, moduleSpecifier, layout);
					if (file === null) {
						throw new Error(`showcase:generate — ${moduleSpecifier} does not resolve to a kit file`);
					}
					return reader.entriesOf(file, moduleSpecifier, layout.tsconfig);
				}),
			);
			return { slug, entries: orderEntries(slug, entries) };
		}),
	);
}

/** One component's generated API module. */
export function apiModuleSource(componentApi: ComponentApi, layout: KitLayout): string {
	return `// GENERATED by \`pnpm showcase:generate\` — do not edit by hand.
// The ${componentApi.slug} component's API reference, read from the kit's TypeScript.

import type { ApiEntry } from "${layout.showcaseAlias}/showcase-api";

export const API_ENTRIES: readonly ApiEntry[] = ${JSON.stringify(componentApi.entries, null, "\t")};
`;
}

/** The index: every component's API module behind a dynamic import. */
export function apiIndexSource(slugs: readonly string[], layout: KitLayout): string {
	const rows = slugs.map(
		(slug: string): string =>
			`\t[${JSON.stringify(slug)}, async (): Promise<readonly ApiEntry[]> => (await import("${layout.showcaseAlias}/generated/api/${slug}")).API_ENTRIES],`,
	);
	return `// GENERATED by \`pnpm showcase:generate\` — do not edit by hand.
// Every component's API reference, each loaded only when its docs page asks for it.

import type { ApiEntry } from "${layout.showcaseAlias}/showcase-api";

export type LoadApiEntries = () => Promise<readonly ApiEntry[]>;

export const SHOWCASE_API: ReadonlyMap<string, LoadApiEntries> = new Map<string, LoadApiEntries>([
${rows.join("\n")}
]);
`;
}

function writeApiModules(root: string, layout: KitLayout): void {
	const apis = extractComponentApis(root, readApiModules(root, layout), layout);
	const dir = path.join(root, API_DIR);
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	for (const componentApi of apis) {
		writeFileSync(path.join(dir, `${componentApi.slug}.ts`), apiModuleSource(componentApi, layout));
	}
	writeFileSync(
		path.join(root, API_INDEX_FILE),
		apiIndexSource(
			apis.map(({ slug }): string => slug),
			layout,
		),
	);
	const entryCount = apis.reduce((total: number, { entries }: ComponentApi): number => total + entries.length, 0);
	process.stdout.write(`showcase api: ${String(apis.length)} components, ${String(entryCount)} entries\n`);
}

if (import.meta.main) {
	writeApiModules(process.cwd(), KIT_LAYOUT);
}
