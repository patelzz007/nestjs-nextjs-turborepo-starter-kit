// ============================================
// showcase-loaders.ts - a component's generated modules, loaded by slug
// ============================================
// The generator writes one lazily loaded module per component for its features,
// its written content and its API reference. Features left out are a programming
// error (the screen shows its load failure); written content and an API reference
// left out read as none yet.

import { mapValue } from "@workspace/ui-native/lib/map";

import { SHOWCASE_API } from "./generated/api";
import { SHOWCASE_CONTENT } from "./generated/content";
import { SHOWCASE_FEATURE_SETS } from "./generated/feature-sets";
import type { ApiEntry } from "./showcase-api";
import type { ShowcaseContent } from "./showcase-content";
import { MissingShowcaseFeaturesError } from "./showcase-errors";
import type { ShowcaseComponentModule } from "./showcase-feature";

/** A component's features, examples and guidelines. */
export function loadShowcaseFeatureSet(slug: string): Promise<ShowcaseComponentModule> {
	return mapValue(SHOWCASE_FEATURE_SETS, slug, (): Promise<ShowcaseComponentModule> => Promise.reject(new MissingShowcaseFeaturesError(slug)))();
}

/** A component's overview and docs; `null` while it has none written. */
export function loadShowcaseContent(slug: string): Promise<ShowcaseContent | null> {
	return mapValue(SHOWCASE_CONTENT, slug, (): Promise<ShowcaseContent | null> => Promise.resolve(null))();
}

/** A component's API reference. */
export function loadShowcaseApi(slug: string): Promise<readonly ApiEntry[]> {
	return mapValue(SHOWCASE_API, slug, (): Promise<readonly ApiEntry[]> => Promise.resolve([]))();
}
