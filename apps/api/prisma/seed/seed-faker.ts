import { createHash } from "node:crypto";

import { base, en, Faker } from "@faker-js/faker";

import { SEED_LOCALE } from "./seed-locale";

// ---------------------------------------------------------------------------
// The seed's one source of generated data: @faker-js/faker.
//
// Every generated value (names, addresses, phone numbers, amounts, dates,
// picks) comes from a faker over `en_MY` (Malaysian data written in English,
// this starter's default; seed-locale.ts). Each dataset section gets its own
// faker, seeded by `--seed` and the section's label, so adding a draw in one
// section never shifts another section's values, and the same `--seed` always
// rebuilds the same dataset. Ids come from seed-uuid.ts, never from a faker;
// secrets (tokens, keys, passwords) use `crypto`.
// ---------------------------------------------------------------------------

/** Largest accepted `--seed`: seeds are unsigned 32-bit integers (the contract `pnpm db:seed` documents). */
export const MAX_RANDOM_SEED = 0xffff_ffff;

/** How many 32-bit words of the section key's hash seed faker's generator (all 256 bits). */
const SEED_WORDS = 8;
const BYTES_PER_WORD = 4;

/** A `--seed` outside the documented range (an unsigned 32-bit integer). */
export class InvalidRandomSeedError extends Error {
	/**
	 * **Design:** a named error, so the seed CLI can report a bad `--seed` apart from other failures.
	 */
	public constructor(public readonly seed: number) {
		super(`Random seed must be an integer between 0 and ${String(MAX_RANDOM_SEED)} (received ${String(seed)})`);
		this.name = "InvalidRandomSeedError";
	}
}

/**
 * The generator seed of one dataset section: the SHA-256 of `seed:label` as eight 32-bit words, so two sections (or
 * two seeds) never share a sequence.
 *
 * **Design:** SRP — key derivation only; pure.
 */
function sectionSeedWords(seed: number, label: string): number[] {
	const digest = createHash("sha256")
		.update(`${String(seed)}:${label}`)
		.digest();
	const words: number[] = [];
	for (let index = 0; index < SEED_WORDS; index += 1) {
		words.push(digest.readUInt32BE(index * BYTES_PER_WORD));
	}
	return words;
}

/**
 * A faker for one dataset section, fully determined by `(seed, label)`.
 *
 * **How to use:** `seedFaker(options.seed, "merchant-network").number.int({ min: 1, max: 6 })`; seed modules
 * usually go through `sectionFaker(label)` (helpers.ts), which supplies the run's seed.
 * **Where to use:** seed modules and their specs.
 * **Design:** Factory Method — the only place a seed faker is built (locale chain and seeding in one spot, DRY);
 * callers depend on faker-js's `Faker` API, not on how it was seeded (DIP).
 *
 * @throws InvalidRandomSeedError when `seed` is not an integer in 0 … {@link MAX_RANDOM_SEED}.
 */
export function seedFaker(seed: number, label: string): Faker {
	if (!Number.isInteger(seed) || seed < 0 || seed > MAX_RANDOM_SEED) {
		throw new InvalidRandomSeedError(seed);
	}
	const faker = new Faker({ locale: [SEED_LOCALE, en, base] });
	faker.seed(sectionSeedWords(seed, label));
	return faker;
}
