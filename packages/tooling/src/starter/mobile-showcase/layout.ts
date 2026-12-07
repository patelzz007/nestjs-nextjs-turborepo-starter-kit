// What the showcase generator needs from the app it generates for: where the
// showcase and the kit are, the app's conventions (anchors, the docs' fenced
// blocks) and its catalog. The app owns all of these and passes them in (its
// scripts/showcase.ts), so the generator never imports the app: the starter
// kit (apps/mobile + packages/ui-native) and expo-boilerplate (src/ + src/ui)
// run the same generator with their own layout.
//
// The data types below are what the generator writes into the generated
// modules. The app declares the same shapes (showcase-api.ts,
// showcase-content.ts) and types the generated modules with its own, so the
// app's type check fails if the two ever drift apart.

import type { ShowcaseFences, ShowcaseOverview } from "../../showcase-core/index.ts";

/** Where the showcase and the kit are, relative to the app's root, and the app's conventions. */
export interface ShowcaseLayout {
	/** The app's root: every path below is relative to it. */
	readonly appRoot: string;
	/** The examples, one folder per component. */
	readonly examplesDir: string;
	/** The generated modules. */
	readonly generatedDir: string;
	/** The kit's source folder (`components/`, `lib/` inside). */
	readonly kitDir: string;
	/** The specifier prefix the app imports the kit by (`@workspace/ui-native/` + `components/button`). */
	readonly kitAlias: string;
	/** The tsconfig whose program type-checks the kit (relative to the app's root). */
	readonly tsconfig: string;
	/** The app's anchor for a label ("Diagnostics & Actions" → `diagnostics-actions`). */
	readonly anchorOf: (label: string) => string;
	/** The fenced-block languages of a docs page: the API reference's, and one example's (its body is the example's id). */
	readonly fences: ShowcaseFences;
}

/** The layout as an app hands it over: its root as a file URL (`new URL("..", import.meta.url)`), so the app needs no Node module. */
export interface ShowcaseAppLayout extends Omit<ShowcaseLayout, "appRoot"> {
	readonly appUrl: URL;
}

/** One catalog component, as the generator reads it. */
export interface ShowcaseCatalogComponent {
	/** The component's folder of examples and its page. */
	readonly slug: string;
	/** The component's exported name. */
	readonly name: string;
	/** The kit modules whose exports make up its API, its main one first (`button`, `lib/use-file-upload`). */
	readonly modules: readonly string[];
}

// ── What the generated modules hold ────────────────────────────────────────

// The API and prose shapes are the shared core's (the web showcase writes the same ones).
export type { ApiEntry, ApiEntryKind, ApiProp, ShowcaseFaqEntry, ShowcaseFences, ShowcaseOverview } from "../../showcase-core/index.ts";

/** An example a docs screen shows inline, with its exact source. */
export interface ShowcaseDocsExample {
	readonly id: string;
	readonly label: string;
	readonly anchor: string;
	/** The example's file name in its component's folder (`code-block-17`). */
	readonly file: string;
	readonly source: string;
}

/** The docs screen: Markdown with the two fenced blocks of its own, and every example the body shows, by id. */
export interface ShowcaseDocs {
	readonly body: string;
	readonly examples: readonly ShowcaseDocsExample[];
}

export interface ShowcaseContent {
	readonly overview: ShowcaseOverview;
	readonly docs: ShowcaseDocs;
}
