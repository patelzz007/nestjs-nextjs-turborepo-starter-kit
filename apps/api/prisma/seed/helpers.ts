import * as crypto from "crypto";

import { DAY_MS } from "@workspace/shared";

import type { Faker } from "@faker-js/faker";

import { seedFaker } from "./seed-faker";
import { DEFAULT_RANDOM_SEED } from "./seed-options";

// ---------------------------------------------------------------------------
// Random helpers
// ---------------------------------------------------------------------------

/**
 * The `--seed` of this run; every {@link sectionFaker} derives from it. Seeded (never `Math.random()`), so the same
 * `--seed` yields the same dataset. Secrets (tokens, keys) never come from a faker — they use `crypto`.
 */
let runSeed: number = DEFAULT_RANDOM_SEED;

/**
 * Sets this run's seed (call once per scenario run, before any section faker is made).
 *
 * **How to use:** `useSeedRandom(options.seed)` at the top of a scenario.
 * **Where to use:** scenario entry points only.
 * **Design:** SRP — the only writer of the run seed; readers go through {@link sectionFaker}.
 */
export function useSeedRandom(seed: number): void {
	runSeed = seed;
}

/**
 * A faker of its own for one section of the dataset, seeded by this run's `--seed` and the section's label.
 *
 * Each section draws from its own sequence, so adding rows to one section never changes another section's data.
 *
 * **How to use:** `new ProductFactory(sectionFaker("products"), now)`.
 * **Where to use:** seed modules, once per factory.
 * **Design:** Factory Method over `seedFaker`; ISP — callers name a section, never handle the seed.
 */
export function sectionFaker(label: string): Faker {
	return seedFaker(runSeed, label);
}

/** Lowest first/last octet of a seeded address: never a network (`x.x.x.0`) or `0.x.x.x` address. */
const MIN_EDGE_OCTET = 1;
/** Highest first/last octet of a seeded address: never a broadcast (`x.x.x.255`) address. */
const MAX_EDGE_OCTET = 254;
/** Highest middle octet. */
const MAX_OCTET = 255;

/**
 * A public-looking IPv4 address for seeded sessions and logs: no network (`.0`) or broadcast (`.255`) ending, no
 * `0.` start — the API's header validation accepts every address this returns.
 *
 * **How to use:** `randomIpv4(sectionFaker("device-sessions"))`.
 * **Where to use:** seed modules that write device sessions or request logs.
 * **Design:** SRP (one rule: a believable address); DIP — the caller injects the faker, so each dataset section keeps
 * its own sequence (the module-wide `rand` / `randInt` helpers this replaced shared one sequence across sections).
 */
export function randomIpv4(faker: Faker): string {
	const octets: readonly number[] = [
		faker.number.int({ min: MIN_EDGE_OCTET, max: MAX_EDGE_OCTET }),
		faker.number.int({ min: 0, max: MAX_OCTET }),
		faker.number.int({ min: 0, max: MAX_OCTET }),
		faker.number.int({ min: MIN_EDGE_OCTET, max: MAX_EDGE_OCTET }),
	];
	return octets.map(String).join(".");
}

// Epoch-millisecond helpers (DB stores BigInt epoch ms).
export const daysAgo = (n: number): number => Date.now() - n * DAY_MS;
export const daysFromNow = (n: number): number => Date.now() + n * DAY_MS;

/** Lowercase hex SHA-256 of raw bytes (file / message content hashes). */
export function sha256BytesHex(bytes: Uint8Array): string {
	return crypto.createHash("sha256").update(bytes).digest("hex");
}
