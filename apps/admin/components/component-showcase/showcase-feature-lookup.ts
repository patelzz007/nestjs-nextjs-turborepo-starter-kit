import { SHOWCASE_FEATURE_INDEX } from "@/components/component-showcase/generated/feature-index";
import type { ShowcaseFeatureSummary } from "@/components/component-showcase/showcase-feature";
import { MissingShowcaseFeaturesError } from "@/components/component-showcase/showcase-errors";

/**
 * A catalog component's features, in page order. Every catalog component has generated features (the features
 * generator's test holds the index to the catalog), so a slug without any is a programming error and fails loudly,
 * like `ShowcaseFeatures` does, rather than drawing a component with nothing in it.
 */
export function showcaseFeaturesOf(slug: string): readonly ShowcaseFeatureSummary[] {
	const features = SHOWCASE_FEATURE_INDEX.get(slug);
	if (features === undefined) {
		throw new MissingShowcaseFeaturesError(slug);
	}
	return features;
}
