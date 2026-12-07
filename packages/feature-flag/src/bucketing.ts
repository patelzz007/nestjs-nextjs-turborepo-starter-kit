// ── Stable buckets (GLOSSARY: rollout unit) ──────────────────────────────────────────────────────
// A subject's bucket is a stable FNV-1a hash of a seed and its id, so the same subject always lands in the
// same place: raising a percentage only ever adds subjects, and an experiment keeps each subject's variant.

/** Buckets a percentage is cut into: one per percent. */
export const BUCKETS = 100;

const FNV_OFFSET_BASIS = 2_166_136_261;
const FNV_PRIME = 16_777_619;

/**
 * The bucket (0–99) of `id` under `seed`: a 32-bit FNV-1a hash of `seed:id`, modulo 100.
 *
 * **How to use:** `bucketOf(rolloutSeed("checkout"), userId)`; prefer {@link isWithinPercentage} for a yes/no.
 * **Where to use:** shares and experiment variants; never for anything secret (FNV is not cryptographic).
 * **Design:** Pure function (SRP); deterministic, so every instance and every client agrees without coordination.
 */
export function bucketOf(seed: string, id: string): number {
	let hash = FNV_OFFSET_BASIS;
	// Iterating a string yields whole characters, so each has a code point (`Number` only narrows the type).
	for (const character of `${seed}:${id}`) {
		hash = Math.imul(hash ^ Number(character.codePointAt(0)), FNV_PRIME) >>> 0;
	}
	return hash % BUCKETS;
}

/**
 * Whether `id` falls inside `percentage` under `seed` (its bucket is below the percentage).
 *
 * **How to use:** `isWithinPercentage(rolloutSeed(key), unitId, 25)`.
 * **Where to use:** a rule's share and an experiment's traffic.
 * **Design:** Pure function composed from {@link bucketOf} (SRP).
 */
export function isWithinPercentage(seed: string, id: string, percentage: number): boolean {
	return bucketOf(seed, id) < percentage;
}

/**
 * The seed a feature flag's (or config's) percentages share, so a ramp only ever adds subjects.
 *
 * **How to use:** `rolloutSeed(flagKey)` as the seed of {@link isWithinPercentage}.
 * **Where to use:** shares of rules.
 * **Design:** Named seed function (SRP) so every caller seeds the same way.
 */
export function rolloutSeed(key: string): string {
	return key;
}

/**
 * The seed deciding whether a subject takes part in an experiment.
 *
 * **How to use:** `isWithinPercentage(experimentTrafficSeed(salt), unitId, trafficPercentage)`.
 * **Where to use:** experiment traffic.
 * **Design:** Named seed function (SRP); apart from the variant seed, so taking part and the variant are independent.
 */
export function experimentTrafficSeed(salt: string): string {
	return `experiment:${salt}:traffic`;
}

/**
 * The seed deciding which variant a taking-part subject gets.
 *
 * **How to use:** `variantAt(variants, bucketOf(experimentVariantSeed(salt), unitId))`.
 * **Where to use:** experiment variants.
 * **Design:** Named seed function (SRP).
 */
export function experimentVariantSeed(salt: string): string {
	return `experiment:${salt}:variant`;
}

/**
 * The variant a bucket falls in: variants take consecutive slices of the 100 buckets in order, each as wide as its
 * allocation. Null when the allocations don't reach the bucket (they always share 100% once validated).
 *
 * **How to use:** `variantAt(experiment.variants, bucket)`.
 * **Where to use:** experiment variants.
 * **Design:** Pure generic function (SRP): any variant shape with an `allocation` fits.
 */
export function variantAt<TVariant extends { readonly allocation: number }>(variants: readonly TVariant[], bucket: number): TVariant | null {
	let upper = 0;
	for (const variant of variants) {
		upper += variant.allocation;
		if (bucket < upper) {
			return variant;
		}
	}
	return null;
}
